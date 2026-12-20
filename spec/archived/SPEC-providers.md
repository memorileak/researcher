# Spec Delta: Multi-provider LLM support

Status: implemented

Original spec: `SPEC.md` (V1). Build order of the three deltas: **providers** → search-context → enrichment.

## Objective

Let the agent call LLMs other than a plain OpenAI-compatible `/chat/completions` endpoint: OpenAI, OpenRouter, Anthropic and GitHub Copilot. The provider and model are chosen from the environment on every start, so the user can interrupt, change them and `resume`.

## Current Behavior

`src/lib/llm.ts` posts to `${LLM_BASE_URL}/chat/completions` with a Bearer key and reads `choices[0].message.content`. `Env` has `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`, `LLM_CONTEXT_TOKENS`. The `ChatFn` contract (`messages -> Promise<string>`) is used by `SummarizeNode`, `ReportNode` and `mapReduce`.

## New Behavior

### Typed built-in registry (no external plugins)

- `src/lib/providers/types.ts`: `ChatProvider = { chat(req: ChatRequest, fetchFn: FetchFn): Promise<string> }`. `ChatRequest` is a parsed class holding `messages`, `model`, `apiKey`, `baseUrl`, `headers`.
- Three **protocol** implementations, one file each: `openaiChat.ts` (`/chat/completions`), `openaiResponses.ts` (`/responses`), `anthropic.ts` (`/messages`).
- `src/lib/providers/registry.ts`: a typed map of **presets**. A preset = protocol + default base URL + default headers + default API style.

| `LLM_PROVIDER`     | Default protocol   | Default base URL                | Preset headers                                                    |
| ------------------ | ------------------ | ------------------------------- | ----------------------------------------------------------------- |
| `openai` (default) | chat               | `https://api.openai.com/v1`     | `Authorization: Bearer <key>`                                     |
| `openrouter`       | chat               | `https://openrouter.ai/api/v1`  | `Authorization: Bearer <key>`                                     |
| `anthropic`        | anthropic messages | `https://api.anthropic.com/v1`  | `x-api-key: <key>`, `anthropic-version: 2023-06-01`               |
| `ghcp`             | chat               | `https://api.githubcopilot.com` | `Authorization: Bearer <key>` plus the four Copilot headers below |

Copilot headers (from the user's working OpenCode config), kept in one constant block:

```
User-Agent: GithubCopilot/1.388.0
Editor-Plugin-Version: copilot/1.388.0
Editor-Version: vscode/1.151.1
Copilot-Integration-Id: vscode-chat
```

Risk accepted by the user: these headers mimic the VS Code Copilot client. This is not an officially supported third-party API and can break or be restricted at any time.

### Environment variables (all read at startup, never stored in `state.json`)

| Var                                              | Meaning                                                                                                                                                                                                             |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LLM_PROVIDER`                                   | One of the registry keys. Default `openai`. Unknown value fails in `Env.parse`, listing the valid names.                                                                                                            |
| `LLM_API_STYLE`                                  | Optional `chat` or `responses`. Overrides the preset's default. Needed for e.g. Copilot `mai-code-*` models. `anthropic` rejects `responses`.                                                                       |
| `LLM_API_KEY`, `LLM_MODEL`, `LLM_CONTEXT_TOKENS` | Unchanged.                                                                                                                                                                                                          |
| `LLM_BASE_URL`                                   | Optional override of the preset's base URL (trailing slashes trimmed). The old `https://api.openai.com/v1` default moves into the `openai` preset.                                                                  |
| `LLM_MAX_OUTPUT_TOKENS`                          | Optional positive integer. Sent as `max_tokens` (anthropic, required by that API; default 16384 when unset) and as the output cap for other protocols only when set.                                                |
| `LLM_EXTRA_HEADERS`                              | Optional JSON object of string values. Merged over the preset headers (case-insensitive name match), so Copilot versions can be updated without a rebuild. Malformed JSON or non-string values fail in `Env.parse`. |

### Protocol details

- **chat:** body `{model, messages}`; reply `choices[0].message.content`.
- **responses:** body `{model, input: <messages>}`; reply text is read from `output[]` items of type `message`, concatenating `content[]` parts of type `output_text`. (Verify the exact shape against the provider docs before implementing.)
- **anthropic:** the `system` message goes to the top-level `system` field; remaining messages go in `messages`; `max_tokens` is required (from `LLM_MAX_OUTPUT_TOKENS`, default 16384); reply text is the concatenation of `content[]` blocks of type `text`.
- All protocols: HTTP errors include the status and the (truncated) response body in the error trace; an empty reply text is an error.

### Structure

- `Env` stays environment-only for V1 of this delta. A provider config file is deferred (see below).
- `llm.ts` keeps exporting `makeChat(env, fetchFn): ChatFn`, so no node or `mapReduce` changes. It resolves the provider once, merges headers, and delegates.
- `Env` gains `llmProvider`, `llmApiStyle`, `llmExtraHeaders`, `llmMaxOutputTokens` fields; `llmBaseUrl` default now comes from the preset.

## Success Criteria

1. With only the V1 env vars set, behavior is identical to today (provider `openai`, chat).
2. `LLM_PROVIDER=anthropic` sends `x-api-key` and `anthropic-version`, no `Authorization`, to `/messages`, and returns the text blocks.
3. `LLM_PROVIDER=openrouter` posts chat to the OpenRouter base URL.
4. `LLM_PROVIDER=ghcp` sends all four Copilot headers plus `Authorization: Bearer <LLM_API_KEY>` (the Copilot key is used exactly like an OpenAI key); with `LLM_API_STYLE=responses` it posts to `/responses`.
5. `LLM_EXTRA_HEADERS` overrides a preset header value and adds new ones; invalid JSON, non-object or non-string values fail at startup with a clear message.
6. Unknown `LLM_PROVIDER`, or `anthropic` with `responses`, fails at startup and lists valid options. No API call and no state write happens first.
7. `state.json` contains no provider, key or header data. Resume after changing `LLM_PROVIDER`/`LLM_MODEL` works.
8. All existing tests still pass. New unit tests with a stubbed `fetch` cover each protocol's request (URL, headers, body) and reply parsing, success and failure, plus `Env.parse` cases.
9. No `any`, no `as`; every external reply is `unknown` until parsed.

## Boundaries

- Always: stub `fetch` in tests; never log API keys (header values must not appear in traces); parse replies as `unknown`.
- Ask first: adding any dependency; adding more providers (Gemini, etc.).
- Never: load provider code by path from env or disk; store credentials or provider choice in `state.json`; make real network calls in tests.

## Out of Scope (Deferred)

- User-supplied external plugin files (declined for now).
- Gemini native, Ollama/vLLM presets (they work today via `openai` + `LLM_BASE_URL`).
- Provider config file with named profiles (e.g. `llm.json` selected by `LLM_PROFILE`, env vars overriding). Revisit if the env var count becomes unwieldy or the user switches between several setups often.
- Copilot token exchange, streaming, tool use, retries.

## Open Questions

- None. Resolved: `max_tokens` is configurable via `LLM_MAX_OUTPUT_TOKENS` (default 16384 for Anthropic); Copilot uses `LLM_API_KEY` as a Bearer token like OpenAI.
