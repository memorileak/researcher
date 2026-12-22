# Implementation Plan: Zero-value struct fields

Source spec: none yet (refactor; behavior must not change). SPEC.md needs only a short note on the "zero-value, not undefined" convention (Task 12).

## Overview

New project rule: every data class has a `static new()` that initializes **every field to its type's empty/zero value** (`""`, `0`, `false`, `[]`, `{}`), and a `parse(raw: unknown)` that fills and validates. Today all 13 classes declare fields as `T | undefined` and `new()` sets them to `undefined`. As a result ~45 `assert(x !== undefined, "No ...")` checks and `need*` helpers exist only to narrow types. With zero-value fields the types become plain `T`, those narrowing asserts become meaningless and are replaced by **semantic** checks (non-empty, > 0) only where an unparsed/empty struct is a real bug.

## Scan results

Classes with `T | undefined` fields (all must change):

| Class                                           | File                          | Notes                                                                                                                                                    |
| ----------------------------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SearchResult, Finding, QueueItem, Decomposition | `src/struct/`                 | leaf data; `parse` already validates; simple                                                                                                             |
| PendingReview, PendingDecomposition             | `src/struct/`                 | nested class fields; and `ResearchState.pendingReview/pendingDecomposition` use `undefined`/`null` as "nothing pending"                                  |
| Config                                          | `src/struct/Config.ts`        | `new()` = zeros; `parse` supplies defaults (20, 32768, ..., enrich true) so `Config.new()` (zeros) differs from `Config.defaults()`. Must stay explicit. |
| Command                                         | `src/struct/Command.ts`       | `kind` is a union (`"new" \| "resume"`); needs zero (`""` or widen type)                                                                                 |
| Env                                             | `src/struct/Env.ts`           | `llmProvider`/`llmApiStyle` are unions; `llmMaxOutputTokens` uses undefined = "unset"                                                                    |
| Shared                                          | `src/struct/Shared.ts`        | holds functions (`fetchFn`, `ask`), `state`, `env`, `current`; per-run scratch (`results`, `nextQueries`, `reviewCommand`) reset in `PickQueryNode`      |
| ResearchState                                   | `src/struct/ResearchState.ts` | `version: 5` literal, `status` union, `explored: Set`, `toJSON` maps undefined                                                                           |
| ChatRequest                                     | `src/lib/providers/types.ts`  | same pattern, outside `struct/`; `http.ts` asserts each field                                                                                            |

Consumers whose `!== undefined` asserts depend on the old types:

- `src/node/`: ReportNode(37-38), ReviewQueriesNode(28-31), ReviewSubQueriesNode(27-30), InitNode(51-58,73,77,98,101,121-125), SummarizeNode(40-41), EnqueueSubQueriesNode(21-22,40), DecomposeNode(31,68-71), PickQueryNode(12,15-16), EnqueueNode(21-23,44,56), SearchNode(21-24)
- `src/lib/`: `shared.ts` (`needState/needEnv/needFetch/needAsk/...`), `brave.ts`(23), `store.ts`(74), `providers/http.ts`(9-23), `openaiChat.ts`(9), `openaiResponses.ts`(10), `anthropic.ts`(17)
- Tests: `structs.test.ts`, `state.test.ts`, `nodes.test.ts` (14 `undefined` uses), `researchFlow.test.ts`, `phase2.test.ts`, `providers.test.ts`, `testUtil.ts`.

Dependency graph (leaf first; refactor bottom-up):

```
SearchResult ─┬─> Finding ─┬─> PendingReview ──┐
QueueItem ────┴────────────┘                   ├─> ResearchState ─> Shared
Decomposition                PendingDecomposition┘        ^
Config ───────────────────────────────────────────────────┘
Command, Env, ChatRequest  (independent leaves; consumed by InitNode / providers)
```

## Architecture Decisions

1. **Zero value, not `undefined`.** Fields become `T`. `new()` sets `""`, `0`, `false`, `[]`, `{}`; nested classes get `Child.new()`; sets get `new Set()`.
2. **Presence is expressed explicitly, not by `undefined`.** Where "absent" is meaningful, keep one of:
   - `0` / `""` meaning "unset", documented on the field (e.g. `llmMaxOutputTokens = 0` → provider default; `Config` zero never reaches use because `parse` applies defaults).
   - For `pendingReview` / `pendingDecomposition`: keep the _object_ always present, add `isPending(): boolean` (`item.query !== ""`). Persisted JSON stays `null` when not pending (see Risks, state format is unchanged).
3. **Unions get a real zero member only if cheap.** `ResearchStatus`: keep `"running"|"reporting"|"done"` and zero-value `"running"` (matches `start`). `Command.kind`: widen to `"new"|"resume"|""`? Prefer `""` as unparsed zero value; parse never returns it. `Env.llmProvider` zero = `DEFAULT_PROVIDER`, `llmApiStyle` = that preset's default. `version` becomes `number`, zero `0`, `parse` still asserts `=== 5`. (Decision to confirm, see Open Questions.)
4. **Narrowing asserts are replaced by semantic asserts at the point of use only when valuable**, e.g. `assert(isNonEmptyString(env.braveApiKey))` in `brave.ts` (still catches an unparsed Env), and dropped when the invariant is already guaranteed by `parse` (e.g. Config numbers). No behavior change for valid runs.
5. **`parse` keeps validating exactly as today.** Zero-valued fields never leak through `parse`: every field is assigned from validated input. `Config.parse` keeps its defaults.
6. **`need*` helpers in `lib/shared.ts`** (`needState`, `needEnv`, `needFetch`, `needAsk`, ...) stay only if the field can still be "unset" for a semantic reason (`shared.state` before Init). Otherwise remove. Decide per helper in Task 10.
7. **No state version bump.** On-disk JSON shape is unchanged (`null` for no pending, `undefined` never serialized), so existing v5 state files keep working. A test pins this.
8. `src/lib/pocketflow.ts` is vendored: not touched.
9. Style (per AGENTS.md): `attempt/attemptSync/assert`, no `any`/`as`, guard clauses, one-expression lambdas only.

## Task List

Each task = one struct (or one tightly coupled pair) plus every consumer and test that depended on its `undefined`-ness. Each leaves `pnpm build && pnpm test` green.

### Phase 1: Safety net + leaf structs

- [x] Task 1: Characterization tests for `new()` zero values and state round-trip (pins JSON format)
- [x] Task 2: SearchResult, Finding, QueueItem zero-value
- [x] Task 3: Decomposition zero-value (+ DecomposeNode)

### Checkpoint: Leaves

- [x] `pnpm build` and `pnpm test` green; review with human

### Phase 2: Pending + Config

- [x] Task 4: PendingReview, PendingDecomposition zero-value with `isPending()`
- [x] Task 5: Config zero-value (+ SearchNode, ReportNode, InitNode config asserts)

### Checkpoint: Pending/Config

- [x] `pnpm build` and `pnpm test` green; review with human

### Phase 3: Edge structs

- [x] Task 6: Command zero-value (+ InitNode command use)
- [x] Task 7: Env zero-value (+ brave.ts, ReportNode, InitNode, llm.ts wiring)
- [x] Task 8: ChatRequest zero-value (+ providers/http.ts, three protocols)

### Checkpoint: Edges

- [x] `pnpm build` and `pnpm test` green; review with human

### Phase 4: Core state

- [x] Task 9: ResearchState zero-value using Tasks 2-5 (+ store.ts, Enqueue*, Review*, PickQuery, Init)
- [x] Task 10: Shared zero-value (+ `lib/shared.ts` helpers, index.ts, testUtil.ts)

### Phase 5: Close-out

- [x] Task 11: Sweep leftover `| undefined` / unnecessary asserts; grep gate
- [x] Task 12: Docs: SPEC.md note, AGENTS.md convention line, archive plan/todo

### Checkpoint: Complete

- [x] `grep -rn "| undefined" src/struct src/lib/providers/types.ts` returns only deliberate cases
- [x] Full test suite green, manual `new` + `resume` run against a saved state works

## Task Details

### Task 1: Characterization tests (safety net)

**Description:** Before changing anything, add tests that hold the behavior steady: a v5 state JSON fixture (with and without pending items) parses and re-serializes identically; each `parse` still rejects its current invalid inputs.
**Acceptance criteria:**

- [x] Round-trip test: fixture → `ResearchState.parse` → `JSON.stringify` equals the fixture (pending → `null`).
- [x] Existing rejection cases (blank query, atomic/subQueries mismatch, both pendings set) have a test each, if not already.
      **Verification:** `pnpm test` green BEFORE and AFTER (tests must pass on current code).
      **Dependencies:** None
      **Files:** `src/struct/state.test.ts`, `src/struct/structs.test.ts`
      **Scope:** Small

### Task 2: SearchResult, Finding, QueueItem

**Description:** Fields become `string`/`string[]`/`SearchResult[]`/`boolean`; `new()` assigns `""`, `[]`, `false`. Remove `toRootItem` field-by-field defaults only if redundant. Fix `EnqueueNode` `parentSummary: string | undefined` param.
**Acceptance criteria:**

- [x] No `| undefined` in these three classes.
- [x] `X.new()` test asserts every field is zero.
- [x] `parse` behavior unchanged (Task 1 tests green).
      **Verification:** `pnpm build`; `pnpm test`.
      **Dependencies:** 1
      **Files:** `SearchResult.ts`, `Finding.ts`, `QueueItem.ts`, `EnqueueNode.ts`, `structs.test.ts`
      **Scope:** Small

### Task 3: Decomposition

**Description:** `atomic=false`, `subQueries=[]`. In `DecomposeNode`, `decomposition === undefined` is a _return-value_ absence (disabled/failure path), not a field: keep it, but drop the `assert(decomposition.subQueries !== undefined)` and the `=== true`.
**Acceptance criteria:**

- [x] No `| undefined` fields; `DecomposeNode` has no field-narrowing asserts.
- [x] Decompose tests unchanged and green.
      **Verification:** `pnpm test`.
      **Dependencies:** 1
      **Files:** `Decomposition.ts`, `DecomposeNode.ts`, `nodes.test.ts`
      **Scope:** Small

### Task 4: PendingReview / PendingDecomposition

**Description:** Fields become `QueueItem.new()`, `Finding.new()`, `[]`. Add `isPending()` (`item.query !== ""`). `SummarizeNode`/`DecomposeNode` still create them via `.new()`. `ReviewQueriesNode`, `ReviewSubQueriesNode`, `EnqueueNode`, `EnqueueSubQueriesNode` assert `isPending()` instead of `!== undefined`. `ResearchState` is adapted minimally in this task (see Task 9 for full) so the build stays green; if that is too wide, do Task 9's pending bits here.
**Acceptance criteria:**

- [x] Nodes fail loudly with the same user-meaningful message when nothing is pending.
- [x] `PendingReview.new().isPending() === false`; parsed one is `true`.
- [x] Both-pending invariant still asserted.
      **Verification:** `pnpm test` (nodes + flow tests); resume-with-pending test.
      **Dependencies:** 2, 3
      **Files:** `PendingReview.ts`, `PendingDecomposition.ts`, `ReviewQueriesNode.ts`, `ReviewSubQueriesNode.ts`, `EnqueueNode.ts`, `EnqueueSubQueriesNode.ts`, (+ minimal `ResearchState.ts`, `InitNode.ts`)
      **Scope:** Medium (borderline; split if it exceeds 5 files)

### Task 5: Config

**Description:** Fields become `number`/`boolean`; `new()` zeros. `defaults()`/`parse` unchanged. Delete `assert(config.x !== undefined)` in SearchNode, InitNode, ReportNode (`maxWords`).
**Acceptance criteria:**

- [x] `Config.new()` all zero/false; `Config.defaults()` values unchanged (20, 32768, 700, 5, 4500, 200, 10, enrich true, decompose true, breadthFirst false).
- [x] No `| undefined` in Config; `USAGE`/README defaults unaffected.
      **Verification:** `pnpm test`; grep `config\..* !== undefined` returns nothing.
      **Dependencies:** 1
      **Files:** `Config.ts`, `SearchNode.ts`, `InitNode.ts`, `ReportNode.ts`, `structs.test.ts`
      **Scope:** Medium

### Task 6: Command

**Description:** `kind` zero `""` (type `"new" | "resume" | ""`), `queries=[]`, `slug=""`, `overrides={}`. `InitNode` drops `?? []`, `?? {}`; `command.slug !== undefined` becomes `isNonEmptyString`. `parseNew`: `o.slug = values.slug ?? ""` (empty slug then generated by `slugify`).
**Acceptance criteria:**

- [x] `resume` still requires a slug; `new` without `--slug` still auto-slugs.
- [x] `Command.new()` zero test.
      **Verification:** `pnpm test`; manual `node dist/index.js new --query x` / `resume` argument errors unchanged.
      **Dependencies:** 1
      **Files:** `Command.ts`, `InitNode.ts`, `structs.test.ts`
      **Scope:** Small

### Task 7: Env

**Description:** Strings `""`, `llmContextTokens=0`, `llmMaxOutputTokens=0` (0 = provider default, documented), `llmExtraHeaders={}`, provider/style zero = default provider/preset style. Replace `!== undefined` with `isNonEmptyString`/`> 0` where an unparsed Env is a real bug (`brave.ts`, `ReportNode`, `InitNode`). `llm.ts` passes `0` through; protocols treat `0` as unset (Task 8).
**Acceptance criteria:**

- [x] `Env.parse` rejects the same inputs as today (missing keys, bad numbers, bad provider/style).
- [x] `LLM_MAX_OUTPUT_TOKENS` unset → `0` → Anthropic still sends `DEFAULT_MAX_TOKENS`, OpenAI protocols omit the field.
      **Verification:** `pnpm test`; providers tests.
      **Dependencies:** 1
      **Files:** `Env.ts`, `brave.ts`, `ReportNode.ts`, `InitNode.ts`, `llm.ts`
      **Scope:** Medium

### Task 8: ChatRequest

**Description:** Zero values; `maxOutputTokens=0` means unset. `providers/http.ts` replaces four `!== undefined` asserts with non-empty/length checks (`messages.length > 0`, `model`, `baseUrl` non-empty). Protocols: `r.maxOutputTokens > 0` instead of `!== undefined`; Anthropic `r.maxOutputTokens || DEFAULT` replaced by explicit named check.
**Acceptance criteria:**

- [x] Request bodies byte-identical to today for the same inputs (existing providers tests).
- [x] Empty request fails with a clear assertion.
      **Verification:** `pnpm test` (`providers.test.ts`).
      **Dependencies:** 7
      **Files:** `providers/types.ts`, `http.ts`, `openaiChat.ts`, `openaiResponses.ts`, `anthropic.ts`
      **Scope:** Medium

### Task 9: ResearchState

**Description:** `version=0` (type `number`, `parse` still asserts 5), `slug=""`, `config=Config.new()`, `queue=[]`, `explored=new Set()`, `findings=[]`, pendings `.new()`, `status="running"`. `toJSON`: no undefined branch; non-pending serialize to `null`. `parse` uses `isPending()` for the both-set check. `store.ts` assert uses `isNonEmptyString(state.slug)`. `InitNode` resume branch uses `isPending()`.
**Acceptance criteria:**

- [x] Task 1 round-trip tests green unchanged (JSON format identical).
- [x] Nodes clear pending via `= PendingReview.new()` (not `undefined`).
- [x] Crash/resume with pendingReview and pendingDecomposition still resumes at the right node.
      **Verification:** `pnpm test`; manual: start a run, Ctrl-C at review, `resume`.
      **Dependencies:** 4, 5
      **Files:** `ResearchState.ts`, `store.ts`, `InitNode.ts`, `EnqueueNode.ts`, `EnqueueSubQueriesNode.ts`
      **Scope:** Medium

### Task 10: Shared

**Description:** Zero values: `state=ResearchState.new()`, `env=Env.new()`, `fetchFn` and `ask` stay `| undefined` (confirmed exception), `baseDir=""`, `current=QueueItem.new()`, `results=[]`, `nextQueries=[]`, `reviewCommand` zero (union). `PickQueryNode` resets with `[]`. `lib/shared.ts` `need*` helpers become semantic (`state.slug` non-empty, `env.braveApiKey` non-empty, `ask` provided) or are removed. Update `index.ts` and `testUtil.ts`.
**Acceptance criteria:**

- [x] No `| undefined` in `Shared`.
- [x] A node run on a bare `Shared.new()` still fails loudly (not silently using zero values): covered by one test per `need*` helper kept.
      **Verification:** `pnpm test`; manual end-to-end run.
      **Dependencies:** 9, 7
      **Files:** `Shared.ts`, `lib/shared.ts`, `PickQueryNode.ts`, `index.ts`, `testUtil.ts`
      **Scope:** Medium

### Task 11: Sweep

**Description:** Remove leftover narrowing asserts, `?.` on structs, `=== true` on booleans, unused `need*`; fix tests that built structs by assigning `undefined`.
**Acceptance criteria:**

- [x] `grep -rnE "\| undefined" src/struct src/lib/providers/types.ts` shows only intentional return-type cases.
- [x] `grep -rnE "assert\([^)]*!== undefined" src` shows only non-struct cases (e.g. `Queue is empty`).
      **Verification:** `pnpm build`; `pnpm test`.
      **Dependencies:** 10
      **Files:** varies (≤5)
      **Scope:** Small

### Task 12: Docs and archive

**Description:** Add one line to `SPEC.md` (data-class convention) and AGENTS.md ("fields are zero-valued, `isPending()` for pending"); check off todo; move plan/todo to `tasks/archived/zerovalue-plan.md` / `zerovalue-todo.md`.
**Acceptance criteria:**

- [x] Docs match code; archive done.
      **Verification:** read-through.
      **Dependencies:** 11
      **Files:** `SPEC.md`, `AGENTS.md`, `tasks/*`
      **Scope:** Small

## Risks and Mitigations

| Risk                                                                                | Impact | Mitigation                                                                                                   |
| ----------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------ |
| Zero value silently treated as valid input (e.g. empty `braveApiKey` sent to Brave) | High   | Semantic asserts at use points (Tasks 7, 8, 10); tests that run nodes on bare `.new()` structs expect throws |
| "Absent" semantics lost (`pendingReview`, `maxOutputTokens`, `Command.slug`)        | High   | Explicit `isPending()` / `0 = unset` convention, covered by tests in Tasks 4, 6, 8                           |
| On-disk state changes, breaking resume of existing runs                             | High   | Task 1 pins JSON round-trip; no version bump                                                                 |
| `Config.new()` (zeros) confused with defaults                                       | Med    | Keep `Config.defaults()`; test both; comment on `new()`                                                      |
| Union/literal types (`version: 5`, `status`, `kind`) need a zero member             | Med    | Decision 3; widen types minimally                                                                            |
| Big-bang diff                                                                       | Med    | One struct per task, build+test green each step                                                              |
| Test files assigning `undefined` break compile en masse                             | Low    | Fixed inside the owning task                                                                                 |

## Implementation notes

- With `strictPropertyInitialization`, zero values must be set in a `constructor()` (as in the AGENTS.md example); `static new()` is `return new X()`. Applies to every task.

## Decisions (confirmed by human)

1. `Shared.fetchFn` and `Shared.ask` stay `| undefined` as the one documented exception (functions are not data). `need*` helpers for them stay.
2. `Command.kind` is widened to `"new" | "resume" | ""`; `""` is the zero value and `parse` never returns it.
3. `ResearchState.version` widens to `number` (zero `0`); `parse` still asserts `=== 5`.
4. Pending presence uses always-present objects plus `isPending()`; no `| null` fields.
5. The convention also covers `ChatRequest` and any other data class outside `struct/`.

Task 10 is adjusted accordingly: only `fetchFn` and `ask` keep `undefined`; all other `Shared` fields get zero values.
