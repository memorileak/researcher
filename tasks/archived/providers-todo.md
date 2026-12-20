# Tasks

Verify command for every task unless stated: `pnpm test` (builds, then runs all tests). Spec refs are `SPEC-providers.md` (P), `SPEC-search-context.md` (S), `SPEC-enrichment.md` (E).

## Phase A: Providers

- [x] **A1: Env fields.** Add `llmProvider`, `llmApiStyle`, `llmMaxOutputTokens`, `llmExtraHeaders` to `Env` (new/parse). Validate `LLM_API_STYLE` ∈ {chat, responses}, `LLM_MAX_OUTPUT_TOKENS` positive int, `LLM_EXTRA_HEADERS` JSON object of strings. Provider name checked against the registry key list (a stub list until A3).
  - Acceptance: P criteria 5, 6 (parse part). Invalid JSON, non-string values, unknown provider each fail with a clear message.
  - Files: `src/struct/Env.ts`, `src/struct/structs.test.ts`
- [x] **A2: openaiChat protocol.** Move the current `/chat/completions` logic to `src/lib/providers/openaiChat.ts` behind `ChatProvider`; add `types.ts` (`ChatRequest` class). Failures include status and a truncated body.
  - Acceptance: request URL, headers and body asserted with a stub fetch; reply parsing as today.
  - Files: `src/lib/providers/types.ts`, `openaiChat.ts`, test
- [x] **A3: Registry and `llm.ts`.** `registry.ts` with the `openai` and `openrouter` presets; `makeChat` resolves the provider, merges headers (case-insensitive, extra over preset), delegates. Env uses the registry for validation and the base-URL default.
  - Acceptance: P criteria 1, 3. V1-only env behaves identically; header override works.
  - Files: `src/lib/providers/registry.ts`, `src/lib/llm.ts`, `Env.ts`, tests
- [x] **A4: openaiResponses protocol.** `/responses` with `{model, input}`; reply from `output[]` message items' `output_text` parts. Check the shape against the docs first.
  - Acceptance: stubbed fixture parses; empty text is an error; `LLM_API_STYLE=responses` selects it.
  - Files: `providers/openaiResponses.ts`, `registry.ts`, test
- [x] **A5: anthropic protocol + preset.** `/messages`, `x-api-key`, `anthropic-version`, `system` split out, `max_tokens` from `LLM_MAX_OUTPUT_TOKENS` (default 16384), text blocks concatenated. `anthropic` + `responses` is rejected in Env.
  - Acceptance: P criterion 2; no `Authorization` header sent.
  - Files: `providers/anthropic.ts`, `registry.ts`, `Env.ts`, test
- [x] **A6: ghcp preset.** Base URL and the four Copilot headers as one constant block; Bearer auth; chat by default, responses via `LLM_API_STYLE`.
  - Acceptance: P criterion 4; headers asserted exactly.
  - Files: `registry.ts`, test
- [x] **A7: Startup and docs.** Confirm provider errors list valid names and happen before any state write or API call (flow test). Header values never appear in error traces (test). Update `USAGE`/README env list and fold P into `SPEC.md`.
  - Acceptance: P criteria 6, 7, 9.
  - Files: `src/flow/researchFlow.test.ts`, `src/index.ts` help text, `SPEC.md`

### Checkpoint A

- [ ] `pnpm test` green; manual: one real call each on `openai`-compatible and `ghcp` (and `anthropic` if a key is available); review with human.

## Phase B: Brave LLM Context

- [x] **B1: Config.** Add `maxContextTokens` (default 16384, 1024–32768, flag `--max-context-tokens`); `searchTopK` range 1–50. Add flag to `Command` and USAGE.
  - Acceptance: S criterion 4 (config part); overrides work on resume.
  - Files: `Config.ts`, `Command.ts`, tests
- [x] **B2: SearchResult + state v2.** `SearchResult {title, url, snippets: string[]}` (drop `description`); `ResearchState.version` 2; old files rejected with "state file from an older version; start a new research". Update `testUtil.ts` and fixtures.
  - Acceptance: S criteria 6, 7; all existing tests compile and pass.
  - Files: `SearchResult.ts`, `ResearchState.ts`, `Finding.ts`, `testUtil.ts`, tests
- [x] **B3: brave.ts.** Call `/res/v1/llm/context` with `q`, `maximum_number_of_urls`, `maximum_number_of_tokens`. Parse `grounding.generic`; ignore `poi`/`map`. Query over 600 chars or 75 words fails before the call. 422/429/5xx errors are clear; empty generic on 200 gives `[]`.
  - Acceptance: S criteria 1, 3, 4.
  - Files: `src/lib/brave.ts`, `SearchNode.ts`, tests
- [x] **B4: Prompt and budget.** `renderResults` prints title, URL and snippets. `InitNode` budget check covers `maxContextTokens` + summary tokens + overhead vs `LLM_CONTEXT_TOKENS`, on new and resume.
  - Acceptance: S criteria 2, 5.
  - Files: `prompt.ts`, `tokens.ts`, `InitNode.ts`, tests
- [x] **B5: Integration.** Update flow tests for the new response shape; check snippets persist in `state.json` and in `pendingReview` resume; Sources unchanged.
  - Acceptance: S criteria 6, 8, 9.
  - Files: `researchFlow.test.ts`, `testUtil.ts`, `SPEC.md`

### Checkpoint B

- [ ] `pnpm test` green; manual: a real search with your Brave key, inspect snippets in `state.json`; review with human.

## Phase C: Enrichment

- [x] **C1: Config.** Add `enrich` (default true; `--enrich`/`--no-enrich`) and `maxBackgroundWords` (default 200; `--max-background-words`). `Command` overrides must allow booleans.
  - Acceptance: E criterion 6; resume override works.
  - Files: `Config.ts`, `Command.ts`, tests
- [x] **C2: Finding + state v3.** `Finding.background: string`; state version 3 rejects older files.
  - Acceptance: E criterion 7 (struct part); old files rejected.
  - Files: `Finding.ts`, `ResearchState.ts`, `testUtil.ts`, tests
- [x] **C3: Summarize prompt and parse.** With `enrich` the prompt adds the background rules and the reply requires `background`; without it, the V1 shape and `background: ""`. `parentSummary` stays the summary only.
  - Acceptance: E criteria 1, 2, 3, 7.
  - Files: `prompt.ts`, `SummarizeNode.ts`, `EnqueueNode.ts` (check only), tests
- [x] **C4: Report notes.** `findingToItem` emits labelled summary and background blocks; final and partial prompts require labelled background passages ("Background (model knowledge, not sourced):") inside relevant sections; map-reduce keeps the separation.
  - Acceptance: E criteria 4, 5.
  - Files: `prompt.ts`, `mapReduce.ts`, `ReportNode.ts`, tests
- [x] **C5: Integration.** Flow tests with enrich on and off; docs; fold E into `SPEC.md` and mark all three deltas `Status: implemented`.
  - Acceptance: E criterion 8; whole suite passes.
  - Files: `researchFlow.test.ts`, `SPEC.md`, `SPEC-*.md`

### Checkpoint C (final)

- [ ] `pnpm test` and `pnpm build` pass; manual run with real keys, default (enrich on) and `--no-enrich`; review with human.
