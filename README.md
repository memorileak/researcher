# Researcher

A CLI agent that explores research queries depth-first by default (breadth-first with `--breadth-first`). Each round it searches Brave, has an LLM summarise the results and suggest sub-queries, and lets you edit that list before continuing. Compound queries are first split into focused sub-queries. It ends with a Markdown report that answers your original queries, plus a Sources section.

```sh
pnpm build
node dist/index.js new --query "How do CRDTs work?" [--query "..."] [--slug my-slug] [options]
node dist/index.js resume <slug> [options]
```

Per round the agent shows the current query, the first 100 words of its summary and the recommended queries, and you edit `data/<slug>/next-queries.conf` (one query per line, `#` lines are comments), then answer at the prompt (case-insensitive):

- `done`: use the edited list. An empty list adds nothing and exploration continues with what is queued.
- `stop`: go no further on this route. The file is ignored and no queries are added for this query; queued queries are still explored.
- `end`: end the research. The file is ignored, the whole queue is dropped, and the report is written now from the findings so far.

Order: depth-first (default) explores the queries you list for a query before the older queued ones, so one route is followed to its end, then the next. `--breadth-first` (new runs only) explores in FIFO order instead. A run keeps its order on `resume`. There is no depth limit; use `stop` or `end` to cut a route short.

### Query decomposition

Before searching, every query (including follow-ups) goes through one LLM call that decides whether it is compound, for example a question listing many values. If so, it is not searched. You see the proposed sub-queries in `data/<slug>/next-queries.conf` and answer `done` (use the edited list), `stop` (drop the compound query, add nothing) or `end` (write the report now). The review always prompts. Sub-queries are explored like other queries and get their own follow-ups, but are not split again. The final report is anchored to your original queries, with the notes of their sub-queries grouped under each. Use `--no-decompose` to search every query as written. If the run ends with no findings (e.g. `stop` on your only compound query), the report fails with "No findings to report".

The run also ends when the queue is empty. Ctrl-C at any time and `resume <slug>` to continue.

State is saved in `data/<slug>/state.json`; the report is written to `data/<slug>/`.

## Environment variables

Read at every start and never saved to `state.json`, so you can stop, change provider or model, and `resume`.

| Variable                | Required | Meaning                                                                                                                                                                                 |
| ----------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BRAVE_API_KEY`         | yes      | Brave Search API key (LLM Context endpoint).                                                                                                                                            |
| `LLM_API_KEY`           | yes      | Key for the chosen provider. Sent as `Authorization: Bearer` (openai, openrouter, ghcp) or `x-api-key` (anthropic).                                                                     |
| `LLM_MODEL`             | yes      | Model id as the provider names it, e.g. `gpt-4o`, `claude-sonnet-5.5`.                                                                                                                  |
| `LLM_CONTEXT_TOKENS`    | yes      | The model's context window in tokens. It cannot be discovered, so you supply it. See [Sizing](#sizing-the-numbers).                                                                     |
| `LLM_PROVIDER`          | no       | `openai` (default), `openrouter`, `anthropic`, `ghcp` (GitHub Copilot). Sets the default base URL, auth headers and protocol.                                                           |
| `LLM_API_STYLE`         | no       | `chat` (`/chat/completions`) or `responses` (`/responses`). Default `chat`. Use `responses` for models that need it (e.g. Copilot `mai-code-*`). `anthropic` supports only its own API. |
| `LLM_BASE_URL`          | no       | Overrides the provider's base URL. Use with `openai` for any OpenAI-compatible server (Ollama, vLLM, ...).                                                                              |
| `LLM_MAX_OUTPUT_TOKENS` | no       | Output cap. Anthropic requires one (default 16384). For others it is sent only if set. Must exceed your report size: about 1.5 × `--max-final-report-words`.                            |
| `LLM_EXTRA_HEADERS`     | no       | JSON object of string values, merged over the provider's headers (case-insensitive names). Example: `'{"Editor-Version":"vscode/1.152.0"}'`.                                            |

Invalid values fail at startup, before any API call or state write.

### Provider recipes

```sh
# OpenAI
export LLM_API_KEY=sk-... LLM_MODEL=gpt-4o LLM_CONTEXT_TOKENS=128000

# OpenAI-compatible local server
export LLM_BASE_URL=http://localhost:11434/v1 LLM_API_KEY=x LLM_MODEL=llama3.1 LLM_CONTEXT_TOKENS=32000

# OpenRouter
export LLM_PROVIDER=openrouter LLM_API_KEY=sk-or-... LLM_MODEL=anthropic/claude-sonnet-4 LLM_CONTEXT_TOKENS=200000

# Anthropic
export LLM_PROVIDER=anthropic LLM_API_KEY=sk-ant-... LLM_MODEL=claude-sonnet-4-5 LLM_CONTEXT_TOKENS=200000

# GitHub Copilot (unofficial: mimics the VS Code client headers, can break at any time)
export LLM_PROVIDER=ghcp LLM_API_KEY=... LLM_MODEL=claude-sonnet-5.5 LLM_CONTEXT_TOKENS=200000
export LLM_PROVIDER=ghcp LLM_API_STYLE=responses LLM_MODEL=mai-code-2 ...   # responses-style models
```

## Options

Per-run settings. Saved in `state.json`; on `resume` the saved values are used unless you pass a flag, which replaces and re-saves them.

| Flag                             | Default | Range      | Meaning                                                                                                                                                                                                        |
| -------------------------------- | ------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--search-top-k <n>`             | 20      | 1-50       | Max number of pages Brave returns per query.                                                                                                                                                                   |
| `--max-context-tokens <n>`       | 32768   | 1024-32768 | Max total tokens of page text Brave returns per query. The main driver of summary input size.                                                                                                                  |
| `--max-summary-words <n>`        | 700     | > 0        | Target length of each query's summary (prompt instruction).                                                                                                                                                    |
| `--max-recommended-queries <n>`  | 5       | > 0        | Max sub-queries the LLM suggests per round.                                                                                                                                                                    |
| `--max-final-report-words <n>`   | 4500    | > 0        | Target length of the final report body. The Sources section is added on top.                                                                                                                                   |
| `--breadth-first`                | off     |            | `new` only. Explore in FIFO order instead of depth-first. The order is fixed for the run; `resume` rejects the flag.                                                                                           |
| `--decompose` / `--no-decompose` | on      |            | Split compound queries into sub-queries before searching, with a review. Off searches every query as written.                                                                                                  |
| `--max-sub-queries <n>`          | 10      | > 0        | Max sub-queries the LLM proposes per compound query (prompt instruction; your edited list is not capped).                                                                                                      |
| `--enrich` / `--no-enrich`       | on      |            | Let the LLM add background from its own knowledge. Kept in a separate `background` field, labelled "Background (model knowledge, not sourced):" in the report, never cited, and never passed to child queries. |
| `--max-background-words <n>`     | 200     | > 0        | Target length of each background (only with enrich).                                                                                                                                                           |

Word limits are instructions to the model, not hard cuts.

## Sizing the numbers

All of these must fit in `LLM_CONTEXT_TOKENS` (tokens are estimated as 1.5 per word, plus 1000 fixed overhead):

1. **Search step:** `max-context-tokens + 1.5 × max-summary-words + 1000 <= LLM_CONTEXT_TOKENS`. With the defaults that is 34,818, so use a model with at least ~35k context (the defaults assume about 1M), or lower `--max-context-tokens`. A model with a smaller window fails at startup.
2. **Report step:** `LLM_CONTEXT_TOKENS - 1.5 × max-final-report-words - 1000` must be positive. This is the room for the notes. If the notes exceed it, the agent condenses them in batches (map-reduce) automatically, so a small window still works but costs more LLM calls.
3. **Output:** `LLM_MAX_OUTPUT_TOKENS` (if set) should be at least `1.5 × max-final-report-words`.

Startup checks 1 and 2 and fails with a clear message before any call. If it fails, lower `--max-context-tokens`, `--max-summary-words` or `--max-final-report-words`, or raise `LLM_CONTEXT_TOKENS` if the model really has more room.

Other limits: a query must be at most 600 characters and 75 words (Brave's limit). Brave returns about `--search-top-k` pages but never more than `--max-context-tokens` of text, so raising only one of them rarely helps.

## Notes

- State files from older versions are rejected; start a new research.
- Brave rate limits are not handled (no retries). A 429 fails the run; `resume` continues.
