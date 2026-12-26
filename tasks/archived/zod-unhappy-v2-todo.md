# Todo: `unhappy` v2 and Zod migrations

Plan: `tasks/plan.md`. Verification for every task: `pnpm build` and `pnpm test` green. Per-task `grep` checks use the v1 import (`from "unhappy"`).

Common v2 idiom for Phase 1: `const {at, note} = tracer("fn", {params})`; `attempt(at("step"), () => call(x))`; `assert(at("step"), cond, "msg")`; `throw errWithTrace(at("step"), new Error("..."))`; `tryCatch` and check `error`; no `fmsg`, `Trace`, `str`, `errstr`, `unwrapOr`.

## Phase 1: `unhappy` v2

### Task 1: Migrate `script/build.js`

**Description:** Convert the build script from v1 (`Trace`, `errstr`, `str`) to v2. It is small, gets the build working, and proves the idiom.
**Acceptance criteria:**

- [x] `script/build.js` imports only from `unhappy-v2`; no `Trace`, `fmsg`, `errstr`, `str`
- [x] A failing compile still prints a readable error via `errmsg` and exits non-zero
      **Verification:**
- [x] `pnpm build` passes; introduce a deliberate type error temporarily and confirm output and exit code
      **Dependencies:** None
      **Files:** `script/build.js`, `script/format.js` (also used v1; migrated alongside T2)
      **Scope:** Small

### Task 2: Migrate `src/lib` core

**Description:** Convert store and the pure helpers: `store.ts`, `tokens.ts`, `mapReduce.ts`, `sources.ts`, `runReview.ts`, `review.ts`, `cli.ts`, `shared.ts` (only those that import unhappy). Do not touch `parse.ts`.
**Acceptance criteria:**

- [x] Those files import only `unhappy-v2`
- [x] `slugify`, `assertValidSlug`, `writeFileAtomic`, `saveState`, `loadState`, `assertStateAbsent` use `tracer`/`at`/`note` with ids (slug, file) in diag
- [x] Behaviour unchanged
      **Verification:**
- [x] `pnpm test` (tests that assert on old wrapped messages are adjusted minimally here or listed for T5)
- [x] `grep -l 'from "unhappy"' src/lib/{store,tokens,mapReduce,sources,runReview,review}.ts` is empty
      **Dependencies:** T1
      **Files:** `src/lib/store.ts`, `tokens.ts`, `mapReduce.ts`, `runReview.ts`, `review.ts` (+ small ones)
      **Scope:** Medium

### Task 3: Migrate LLM, Brave and provider layer

**Description:** Convert `llm.ts`, `brave.ts`, `prompt.ts`, `providers/{http,openaiChat,openaiResponses,anthropic,registry}.ts`.
**Acceptance criteria:**

- [x] Files import only `unhappy-v2`
- [x] HTTP failures keep status/url (no secrets such as API keys) in `diag`
- [x] Provider tests pass
      **Verification:**
- [x] `pnpm test` (`providers.test.ts`, `phase2/3` tests)
- [x] Manual: `grep -n "apiKey\|Authorization" ` over diag notes shows no secrets recorded
      **Dependencies:** T1
      **Files:** `src/lib/llm.ts`, `brave.ts`, `prompt.ts`, `src/lib/providers/*.ts`
      **Scope:** Medium (can run in parallel with T2)

### Task 4: Migrate nodes, flow and entry point

**Description:** Convert all `src/node/*Node.ts`, `src/flow/researchFlow.ts`, `src/index.ts`, `node/testUtil.ts`.
**Acceptance criteria:**

- [x] No `from "unhappy"` left outside `src/struct/*`, `src/lib/parse.ts` and test files
- [x] CLI prints errors with `errmsg`; a bad command and a missing env var show the trace
      **Verification:**
- [x] `pnpm test`
- [x] Manual: `node dist/index.js new` (no query) prints usage/error; `node dist/index.js resume nope` prints a readable error with traces
      **Dependencies:** T2, T3
      **Files:** 9 nodes, `researchFlow.ts`, `index.ts`, `testUtil.ts`
      **Scope:** Large, but mechanical. Split into nodes (a) Init/Decompose/ReviewSub/EnqueueSub and (b) Search/Summarize/ReviewQueries/Enqueue/Report/index if it grows.

### Task 5: Migrate tests to v2

**Description:** (Done incrementally inside T2-T4, because each task had to keep tests green: a shared `errmsgMatches` helper in `src/node/testUtil.ts` replaces regexes on wrapped messages.) Update the remaining test files that import `unhappy` or assert on v1 wrapped messages: `nodes.test.ts`, `researchFlow.test.ts`, `phase2.test.ts`, `providers.test.ts`, `state.test.ts`, `structs.test.ts` (imports only), `store.test.ts`.
**Acceptance criteria:**

- [x] Tests assert on message and, where relevant, `error.traces` (func/step)
- [x] No test imports `unhappy` v1 except struct tests that exercise still-v1 struct code (none expected)
      **Verification:**
- [x] `pnpm test` green; test count unchanged or higher
      **Dependencies:** T4
      **Files:** the test files above
      **Scope:** Large; split per file if needed

### Checkpoint: Phase 1

- [x] `pnpm build` and `pnpm test` pass
- [x] `grep -rn 'from "unhappy"' src script` lists only `src/struct/*` and `src/lib/parse.ts`
- [x] CLI smoke test: `new` with a bad flag, `resume` of an unknown slug, and one normal run (or stubbed flow test) behave as before
- [x] Review with human before proceeding

## Phase 2: Zod structs

Pattern per task: schema + `z.infer` type with the same exported name; no `new()`/zero values (absent = `null`); boundary parse via `attemptSync(at("Parse X"), () => X.parse(raw))`; old class, `static new/parse` removed; consumers and tests updated in the same task. Runtime classes (`Shared`, `ChatRequest`) are untouched except as noted in T11.

### Task 6: Leaf structs `SearchResult`, `QueueItem`, `Decomposition`

**Description:** First slice, proves the pattern end to end through the Decompose and Search paths. `Decomposition` carries the cross-field `refine`s and the single-sub-query-becomes-atomic transform.
**Acceptance criteria:**

- [x] Three schemas + types (no `new()`); nonblank-string fields use `.trim().min(1)` semantics matching `isNonEmptyString` (note the old code does not trim `query`; preserve that)
- [x] `Decomposition` rules and normalisation identical to before (tests ported)
- [x] `parse.ts` helpers no longer used by these files
      **Verification:**
- [x] `pnpm test`; struct tests for each rule: invalid input rejected, valid parsed
- [x] `grep -rn "QueueItem.new\|SearchResult.new\|Decomposition.new" src` is empty; sites that built them field by field use typed object literals
      **Dependencies:** Phase 1
      **Files:** `SearchResult.ts`, `QueueItem.ts`, `Decomposition.ts`, `DecomposeNode.ts`, `SearchNode.ts`, tests. Also added `lib/zodParse.ts` (`parseWith(trace, schema, raw)`, prettified Zod errors + trace), `lib/zodCommon.ts` (`nonBlank`), `needCurrent` in `lib/shared.ts`; `Shared.current` became `QueueItem | null` here (pulled forward from T11).
      **Scope:** Medium

### Task 7: `Finding`, `PendingReview`, `PendingDecomposition`

**Description:** Compose the leaf schemas. The pendings are `X | null` in `ResearchState`; `isPending()` and the zero-valued pending are removed. Nodes that reset a pending set it to `null`.
**Acceptance criteria:**

- [x] Schemas nest `SearchResult` / `QueueItem` / `Finding`
- [x] `isPending` and `PendingReview.new`/`PendingDecomposition.new` gone; all call sites use `null` checks
- [x] Error from a nested failure includes the path (e.g. `results.2.url`)
      **Verification:**
- [x] `pnpm test`; nested-failure test asserts path
      **Dependencies:** T6
      **Files:** `Finding.ts`, `PendingReview.ts`, `PendingDecomposition.ts`, `SummarizeNode.ts`, `ReviewQueriesNode.ts`, `ReviewSubQueriesNode.ts`, `EnqueueNode.ts`, tests
      **Scope:** Medium

### Task 8: `Config`

**Description:** Express defaults and ranges in the schema: `.default(20).min(1).max(50)` etc.; `Config.defaults()` becomes `Config.parse({})`; keep `Config.new()` zeros as `newConfig()`. Command overrides are merged through the schema so out-of-range flags fail with a clear message.
**Acceptance criteria:**

- [x] Defaults and ranges identical to `Config.ts` today and to `USAGE`/`README.md`/`SPEC.md`
- [x] Non-integer, zero, negative and out-of-range numbers rejected; wrong-type booleans rejected
- [x] Existing state files with a missing optional field still load as before
      **Verification:**
- [x] `pnpm test`; table-driven test of each field's default and bounds
      **Dependencies:** T6 (style only)
      **Files:** `Config.ts`, `InitNode.ts`, tests
      **Scope:** Small-Medium

### Task 9: `Env`

**Description:** Schema over the env record: required keys, provider enum from `registry.ts`, API style defaulting from the provider preset, `LLM_CONTEXT_TOKENS`/`LLM_MAX_OUTPUT_TOKENS` coerced from strings, `LLM_EXTRA_HEADERS` JSON parsed into a string record; keep context-fit check where it lives today.
**Acceptance criteria:**

- [x] All current accepted/rejected env combinations behave identically
- [x] Missing variables are named in the error; API keys never printed in errors or diag
      **Verification:**
- [x] `pnpm test` (providers/env tests); manual: run with `LLM_API_KEY` unset
      **Dependencies:** T6 (style only); coordinate with `registry.ts`
      **Files:** `Env.ts`, `registry.ts`, `InitNode.ts`, `index.ts`, tests. `Shared.env` became `Env | null` here (pulled forward from T11) with `needEnv` in `lib/shared.ts`.
      **Scope:** Medium

### Task 10: `ResearchState` and `store`

**Description:** Replace the class and its hand-rolled `parse`/`toJSON` with one Zod schema matching the disk shape: `version: z.literal(5)` with the friendly old-version message, `explored: string[]`, nullable pendings, mutual-exclusion `refine`, `config.breadthFirst` required. `saveState` serialises the value directly; no codec. The two `explored.add` sites become an `includes` check plus `push`; `[...state.explored]` spreads become plain reads.
**Acceptance criteria:**

- [x] `state.json` bytes written are identical to the pre-migration output for the same state (key order included)
- [x] A pre-migration version-5 fixture loads; older versions are rejected with the old guidance; missing `config.breadthFirst` is rejected
- [x] Both-pending state rejected
- [x] `ResearchState.start(...)` replaced by `startState(slug, queries, config)`
- [x] Duplicate queries are still not added to `explored`
      **Verification:**
- [x] `pnpm test` incl. round-trip, fixture, rejection and dedup tests
- [x] Manual: `resume` a run created by the pre-migration build (keep one from `data/` as a fixture)
      **Dependencies:** T7, T8
      **Files:** `ResearchState.ts` (adds `startState`, `markExplored`), `store.ts`, `InitNode.ts`, `EnqueueNode.ts`, `EnqueueSubQueriesNode.ts`, tests. `Shared.state` became `ResearchState | null` (pulled forward from T11). Verified: the two real pre-migration `data/*/state.json` files load and re-serialize byte-identical.
      **Scope:** Medium

### Task 11: `Command` and `Shared`

**Description:** `Command` becomes a schema for the result plus `parseCommand(argv)` (keeps `parseArgs`, conflict checks, resume/new rules). `Shared` stays a class with `static new()`; `state`, `env` and `current` become `| null` and each node asserts them non-null in `prep`.
**Acceptance criteria:**

- [x] Every CLI rule in the current `Command.parse` preserved (flag conflicts, blank queries, resume restrictions)
- [x] `USAGE` unchanged
- [x] `Shared.new()` no longer references removed `.new()`s; `fetchFn`/`ask` remain the only `undefined` fields
- [x] A node run with a null `state`/`env`/`current` fails with a traced assertion
      **Verification:**
- [x] `pnpm test`; manual CLI smoke: `new --query x --enrich --no-enrich`, `resume a b`
      **Dependencies:** T8, T10
      **Files:** `Command.ts` (`Command` schema + `parseCommand(argv)`), `index.ts`, tests. The `Shared` nulling and `needX` helpers were already done in T6, T9 and T10; T11 added tests for them. Non-numeric flag values now fail in `parseCommand` (`<key> must be a number`) instead of in `Config`.
      **Scope:** Medium-Large (split nodes into a second commit if needed)

### Task 12: Cleanup and docs

**Description:** Delete `src/lib/parse.ts` (or keep any helper still used), remove the v1 `unhappy` dependency (and lockfile entry), re-point `unhappy` at the v2 tarball and rename every `"unhappy-v2"` import to `"unhappy"`, update docs.
**Acceptance criteria:**

- [x] `package.json` has a single `unhappy` dependency (the v2 tarball) and no `unhappy-v2`; `grep -rn 'unhappy-v2' src script package.json` is empty; `pnpm install` with the store-dir flags succeeds
- [x] `SPEC.md` structures section describes Zod schemas for parsed data, `null` for absent pendings, and zero values only for runtime classes (`Shared`, `ChatRequest`); `AGENTS.md` project layout line updated; README unaffected unless defaults text moved
- [x] plan and todo moved to `tasks/archived/zod-unhappy-v2-plan.md`/`-todo.md`; there was no `SPEC-*.md` delta to archive, the change was folded into `SPEC.md` directly
      **Verification:**
- [x] `pnpm build`, `pnpm test`; one end-to-end `new` run against stubs or real keys
      **Dependencies:** T11
      **Files:** `package.json`, lockfile, `parse.ts`, `SPEC.md`, `AGENTS.md`
      **Scope:** Small

### Checkpoint: Complete

- [x] `pnpm build` and `pnpm test` pass
- [x] No v1 `unhappy` and no hand-written `static parse` classes remain
- [x] Old `state.json` resumes; new runs write identical JSON
- [x] Human review and sign-off
