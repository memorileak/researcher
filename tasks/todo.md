# Task List: Researcher Agent — V1

Spec: SPEC.md. Plan: tasks/plan.md. Test command (after T1): `pnpm test`. Build: `pnpm build`.
Every task also meets: prettier-formatted, AGENTS.md style (unhappy, no `any`/`as`, linear code), `pnpm build` clean.

## Phase 1: Foundation

- [x] **T1: Toolchain, test runner, gitignore** (XS)
  - Acceptance: `@types/node` added; `tsconfig` types include `node`; `pnpm test` builds then runs `node --test` over `dist/**/*.test.js`; `data/` in `.gitignore`; one trivial test passes.
  - Verify: `pnpm test` green; `pnpm build` clean.
  - Files: `package.json`, `tsconfig.json`, `.gitignore`, `src/lib/smoke.test.ts` (deleted once real tests exist)
  - Deps: none. Needs user OK for the added dependency (spec: Ask first; pre-approved in spec).

- [x] **T2: Leaf structs** (S)
  - Acceptance: `Config` (defaults 10/500/5/5000; rejects non-positive integers), `QueueItem`, `SearchResult`, `Finding`, each with `new()`/`parse()`; invalid input throws with trace.
  - Verify: unit tests for valid, missing and wrong-type input per class.
  - Files: `src/struct/{Config,QueueItem,SearchResult,Finding}.ts` + tests
  - Deps: T1

- [x] **T3: State and env structs** (M)
  - Note: the `inputBudget > 0` startup check moved to T10/T19 because it needs both Env and Config.
  - Acceptance: `PendingReview`, `ResearchState` (`explored` as a `Set` in memory, an array in JSON; `version: 1`; `status`), `Env` (BRAVE_API_KEY, LLM_API_KEY, LLM_BASE_URL default, LLM_MODEL, LLM_CONTEXT_TOKENS positive int; fails when `inputBudget` is not positive); `ResearchState.toJSON` round-trips with `parse`; `Shared` class.
  - Verify: round-trip test; missing-env tests for each var; unknown `version` rejected.
  - Files: `src/struct/{PendingReview,ResearchState,Env,Shared}.ts` + tests
  - Deps: T2

- [x] **T4: Store (paths, slug, atomic save/load)** (M)
  - Acceptance: `slugify(firstQuery)` (kebab, max 50, timestamp suffix); `dataDir(slug)`, `saveState` (temp file + rename), `loadState` (parse through `ResearchState.parse`), `new` fails if `state.json` exists; missing or corrupt file gives a trace error.
  - Verify: tests in a temp dir: save→load equality, corrupt JSON error, no partial file on a simulated write failure, slug cases.
  - Files: `src/lib/store.ts` + test
  - Deps: T3

### Checkpoint: Foundation
- [x] `pnpm test` and `pnpm build` pass; structs round-trip; review with human.

## Phase 2: I/O libraries and pure helpers

- [x] **T5: CLI args and env parsing** (M)
  - Acceptance: `new --query ... [--slug]` and `resume <slug>`, the four param flags (kebab-case), unknown flags and missing subcommand/args fail with usage; env parsed into `Env`; resume flags override the saved config.
  - Verify: tests for each subcommand, repeated `--query`, bad numbers, and unknown flags.
  - Files: `src/lib/cli.ts` + test
  - Deps: T3

- [x] **T6: Brave client** (S)
  - Acceptance: `braveSearch(env, query, topK, fetchFn)` calls the correct URL, `count`, and `X-Subscription-Token`; maps `web.results` to `SearchResult[]` via `parse`; HTTP error or malformed body throws with a trace that excludes the API key.
  - Verify: stub-fetch tests for success, an HTTP 500, a malformed body, zero results.
  - Files: `src/lib/brave.ts` + test
  - Deps: T2, T3

- [x] **T7: LLM client** (S)
  - Acceptance: `chat(env, messages, fetchFn)` posts to `{baseUrl}/chat/completions` with bearer auth and returns the content string; HTTP error or missing content throws; the key is never logged.
  - Verify: stub-fetch tests: success, HTTP 429, an empty choices array.
  - Files: `src/lib/llm.ts` + test
  - Deps: T3

- [x] **T8: Summarize prompt and response parsing** (M)
  - Acceptance: `buildSummaryPrompt` omits the parent section for the first query, includes parent query and summary otherwise, includes the numbered results, the full explored list, the word and query limits; `parseSummaryResponse` handles plain and fenced JSON, rejects non-JSON or a wrong shape.
  - Verify: unit tests for both prompt variants (string contains/not-contains) and response parsing.
  - Files: `src/lib/prompt.ts` + test
  - Deps: T2

- [x] **T9: Review file render/parse and wait for `done`** (M)
  - Acceptance: `renderReviewFile` matches the spec format (comment header, explored as `#` lines, recommended as plain lines); `parseReviewFile` ignores `#` and blank lines and trims; `waitForDone(ask)` loops until `done` (case-insensitive, trimmed) using an injected `ask` function; the console message matches the spec.
  - Verify: tests for round-trip, edits, empty list, comments only, `Done`/` done `/other-then-done.
  - Files: `src/lib/review.ts` + test; readline wiring in `src/lib/cli.ts`
  - Deps: T2

### Checkpoint: I/O libraries
- [x] All lib tests pass with stubs; no network used; review with human.

## Phase 3: Report logic

- [ ] **T10: Word and token estimation, budget** (XS)
  - Acceptance: `countWords`, `estimateTokens = ceil(words × 1.5)`, `inputBudget(contextTokens, maxFinalReportWords)` with the 1000 overhead constant.
  - Verify: unit tests, including multi-space, newline and empty input.
  - Files: `src/lib/tokens.ts` + test
  - Deps: T1

- [ ] **T11: Batching and map-reduce driver** (M)
  - Acceptance: `batchByBudget` packs in order; a finding bigger than the budget fails; `reduceToReport(items, budget, llm)` makes a single call when it fits, otherwise map, then merge/repeat; a round that does not shrink fails loudly.
  - Verify: tests with a fake `llm`: single-call path, multi-batch path (call counts and order), non-shrinking fake throws, oversized item throws.
  - Files: `src/lib/mapReduce.ts` + test; report prompts in `src/lib/prompt.ts`
  - Deps: T7, T8, T10

- [ ] **T12: Sources section renderer** (XS)
  - Acceptance: `renderSources(findings)` gives `## Sources`, one subsection per finding in order, `- [title](url)` lines; a finding with no results is rendered without a crash.
  - Verify: unit test with duplicate URLs across findings.
  - Files: `src/lib/sources.ts` + test
  - Deps: T2

### Checkpoint: Report logic
- [ ] Single-call and map-reduce paths both covered; review with human.

## Phase 4: Nodes

- [ ] **T13: InitNode** (M)
  - Acceptance: new research builds state (queue = explored = initial queries, empty parents) and saves it; resume loads it; output action is `pick`/`review`/`finish` per state (`pendingReview` → `review`; queue empty or `done` → `finish`); a `done` state with an existing report prints its path and ends without API calls.
  - Verify: node tests with a temp dir for each action.
  - Files: `src/nodes/InitNode.ts` + test
  - Deps: T4, T5

- [ ] **T14: PickQueryNode and SearchNode** (M)
  - Acceptance: FIFO dequeue into `shared.current` (state is not saved here); Search calls Brave with `searchTopK` and stores results in `shared.results`.
  - Verify: node tests with a stub fetch; PocketFlow typing works without `as`.
  - Files: `src/nodes/{PickQueryNode,SearchNode}.ts` + tests
  - Deps: T6, T13

- [ ] **T15: SummarizeNode** (M)
  - Acceptance: builds the prompt (T8), calls the LLM, parses to `Finding`, appends it to `state.findings`, sets `pendingReview`, saves state. Malformed LLM output throws and leaves the previous state file valid.
  - Verify: node tests with a stub LLM: success, malformed output; the saved JSON contains `pendingReview`.
  - Files: `src/nodes/SummarizeNode.ts` + test
  - Deps: T7, T8, T14

- [ ] **T16: ReviewQueriesNode** (M)
  - Acceptance: writes `next-queries.txt`, prints the message, waits for `done` via the injected reader, parses the file into `shared.nextQueries`; works for a resumed `pendingReview` (uses the stored finding).
  - Verify: node tests with a scripted reader that edits the file before answering.
  - Files: `src/nodes/ReviewQueriesNode.ts` + test
  - Deps: T9, T15

- [ ] **T17: EnqueueNode** (S)
  - Acceptance: appends queue items with the parent query and summary, adds to explored (a duplicate is enqueued again), clears `pendingReview`, saves; returns `continue` or `finish` (an empty list stops even when the queue is non-empty).
  - Verify: tests for duplicates, an empty list with a non-empty queue, and persisted state contents.
  - Files: `src/nodes/EnqueueNode.ts` + test
  - Deps: T16

- [ ] **T18: ReportNode** (M)
  - Acceptance: chooses the single call or map-reduce from the token estimate; appends Sources; writes `report.md`; sets `status: "done"` and saves; the prompt states `maxFinalReportWords`.
  - Verify: node tests with a stub LLM: fits (1 call), a tiny `LLM_CONTEXT_TOKENS` forces map-reduce; the report ends with Sources.
  - Files: `src/nodes/ReportNode.ts` + test
  - Deps: T11, T12, T17

### Checkpoint: Nodes
- [ ] Every node has branch tests; build is clean; review with human.

## Phase 5: Flow, entry, end-to-end

- [ ] **T19: Flow wiring and CLI entry** (M)
  - Acceptance: `researchFlow` connects the nodes per the spec diagram (`continue` → Pick, `finish` → Report, `review` → ReviewQueries); `src/index.ts` parses args/env, builds `Shared`, runs the flow, prints the report path, and catches once with `errmsg` and a non-zero exit.
  - Verify: `pnpm build`; `node dist/index.js` with no args prints usage and exits 1; missing env gives a clear error.
  - Files: `src/flow/researchFlow.ts`, `src/index.ts`
  - Deps: T13–T18

- [ ] **T20: Integration tests (stubbed network)** (M)
  - Acceptance: the criteria in SPEC "Testing Strategy: Integration" pass: a 2-iteration run to a report, stop on an empty list, resume with and without `pendingReview`, a `done` resume makes no API calls, forced map-reduce, duplicates re-explored; resume after a simulated failure at each persisted boundary.
  - Verify: `pnpm test`.
  - Files: `src/flow/researchFlow.test.ts`, fixtures
  - Deps: T19

- [ ] **T21: Manual smoke test and README usage** (S)
  - Acceptance: with real keys, a 1-iteration run produces a sensible `report.md` with Sources; Ctrl-C then `resume` works. Usage and env documented in the SPEC Commands section (no new README unless asked).
  - Verify: manual run recorded in the task notes; mark SPEC V1 done.
  - Files: `SPEC.md` (touch-ups only)
  - Deps: T20

### Checkpoint: Complete
- [ ] All 11 + 8a SPEC success criteria met
- [ ] `pnpm test` and `pnpm build` pass
- [ ] Ready for review
