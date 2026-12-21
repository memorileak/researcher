# Todo: Query decomposition

Plan: `tasks/archived/decompose-plan.md`. Spec: `spec/archived/SPEC-decompose.md`. Write the failing test first for each task. Keep `pnpm test` green after every task.

## Phase 1: Foundation

- [x] Task 1: Structs, config and state version 5
  - Acceptance:
    - `QueueItem` has `rootQuery`, `decomposed`, `splitFrom`; `Finding` has `rootQuery`; both `new()`/`parse()` handle them.
    - `Config.parse({})` gives `maxSubQueries: 10` and `decompose: true`; non-positive or non-integer `maxSubQueries` and non-boolean `decompose` fail.
    - New `PendingDecomposition {item, subQueries}` class; `ResearchState.pendingDecomposition` serialized as `null` when absent.
    - `ResearchState.start` writes `version: 5`; version 4 is rejected with the "older version" error; `pendingReview` and `pendingDecomposition` both set is rejected.
  - Verify: `pnpm test` (struct, state, store tests). All version 4 fixtures and hand-built items and findings updated.
  - Files: `src/struct/QueueItem.ts`, `Finding.ts`, `Config.ts`, `ResearchState.ts`, new `PendingDecomposition.ts`, `src/node/testUtil.ts`, `src/struct/*.test.ts`, `src/lib/store.test.ts`.
  - Scope: M

- [x] Task 2: Flags `--decompose`, `--no-decompose`, `--max-sub-queries`
  - Acceptance:
    - Flags parse into config overrides on `new` and `resume`; both decompose flags together fail; invalid `--max-sub-queries` fails.
    - Overrides are saved in `state.json` and apply on `resume`.
    - `USAGE` documents them.
  - Verify: `Command.parse` unit tests; a test that `new` and `resume` save the right config.
  - Files: `src/struct/Command.ts`, `src/struct/structs.test.ts`, `src/node/InitNode.ts` only if overrides are not applied generically.
  - Scope: S

- [x] Task 3: Propagate `rootQuery`; summarize prompt context
  - Acceptance:
    - Roots get `rootQuery` = query, `decomposed: false`, `splitFrom: ""`.
    - Follow-ups from `EnqueueNode` get the parent's `rootQuery`, `decomposed: false`; `Finding.rootQuery` is set by `SummarizeNode`.
    - Summarize prompt: original-question line when root differs from the query; parent section only when `parentSummary` is non-empty; "split from" line when `splitFrom` is set and differs from `rootQuery`. A root query's prompt is unchanged.
  - Verify: prompt unit tests (cases of success criterion 8), `EnqueueNode` and `SummarizeNode` node tests.
  - Files: `src/lib/prompt.ts`, `src/node/InitNode.ts`, `EnqueueNode.ts`, `SummarizeNode.ts`, `src/lib/phase2.test.ts`, `src/node/nodes.test.ts`.
  - Scope: M

**Checkpoint 1:** `pnpm build && pnpm test` green; the old flow runs unchanged and findings carry `rootQuery`. Review with the human.

## Phase 2: Decomposition nodes

- [x] Task 4: `Decomposition` class and decompose prompt
  - Acceptance:
    - `Decomposition.new()/parse()` handle: valid atomic; valid compound; `atomic: true` with a non-empty list (error); `atomic: false` with 0 (error); `atomic: false` with 1 (becomes `atomic: true`, empty list); blank entries; missing fields; non-JSON. Errors carry trace context.
    - The prompt includes the query, `rootQuery` when different, `maxSubQueries`, and the rules from the spec (self-contained, repeat shared context, do not answer).
  - Verify: unit tests for `parse` and the prompt builder.
  - Files: new `src/struct/Decomposition.ts`, `src/lib/prompt.ts`, `src/struct/structs.test.ts`, `src/lib/phase2.test.ts`.
  - Scope: S

- [x] Task 5: `DecomposeNode`
  - Acceptance:
    - Returns `search` when `config.decompose` is off, when `item.decomposed` is true (no LLM call), or when the reply is atomic (no pending decomposition saved).
    - On compound: sets `pendingDecomposition = {item, subQueries}`, removes the item from the queue/current, saves state, returns `split`.
  - Verify: node tests with a stubbed LLM, including that state on disk holds `pendingDecomposition` and the LLM is not called for skipped cases.
  - Files: new `src/node/DecomposeNode.ts`, `src/node/nodes.test.ts`, `src/node/testUtil.ts`.
  - Scope: S

- [x] Task 6a: Sub-query review file and `ReviewSubQueriesNode`
  - Acceptance:
    - `renderSubQueryReviewFile` writes the layout of the spec; `parseReviewFile(render(...))` returns only the sub-queries, including with hostile compound text.
    - Node writes the file, shows the console message, accepts `done`/`stop`/`end` case-insensitively, re-prompts otherwise, sets `shared.nextQueries` and `shared.reviewCommand`.
  - Verify: unit tests for the render and parse round trip; node tests with a scripted `ask`.
  - Files: `src/lib/review.ts`, new `src/node/ReviewSubQueriesNode.ts`, `src/lib/phase2.test.ts`, `src/node/nodes.test.ts`.
  - Scope: M

- [x] Task 6b: `EnqueueSubQueriesNode` and `InitNode` resume action
  - Acceptance:
    - `done` enqueues the edited list; `stop` adds nothing; `end` clears the queue; an empty list adds nothing; sub-queries enter the explored set.
    - Depth-first `[B]` + `[s1, s2]` gives `[s1, s2, B]`; breadth-first gives `[B, s1, s2]`.
    - Sub-queries carry the compound item's `rootQuery`, `decomposed: true`, `splitFrom` = compound query, and its `parentQuery`/`parentSummary` unchanged.
    - Clears `pendingDecomposition`, saves state, returns `continue` or `finish` (and sets `status: "reporting"` on finish).
    - `InitNode` resume returns `review-split` when `pendingDecomposition` is set; asserts it is never set together with `pendingReview`.
    - Done differently: `InitNode` does not re-check; `ResearchState.parse` already rejects both set.
  - Also done: shared review logic moved to `src/lib/runReview.ts`.
  - Verify: node tests for both orders and all three commands; `InitNode` resume test.
  - Files: new `src/node/EnqueueSubQueriesNode.ts`, `src/node/InitNode.ts`, `src/node/nodes.test.ts`.
  - Scope: M

**Checkpoint 2:** `pnpm build && pnpm test` green. Review with the human before the flow is rewired.

## Phase 3: Wire and anchor

- [x] Task 7: Flow wiring and end-to-end test
  - Acceptance:
    - `PickQueryNode` → `DecomposeNode`; `search`/`split` branches, `review-split` resume path, `continue`/`finish` from `EnqueueSubQueriesNode` as in the spec diagram.
    - End to end with stubbed fetch and scripted review: a compound root split into 3 sub-queries, each with one follow-up, gives the expected exploration order in depth-first and breadth-first; the compound query is never searched.
    - Kill after `split`, `resume` goes to the sub-query review with no new decompose call.
    - A compound root answered `stop` fails the report with "No findings to report" and leaves valid state.
  - Verify: `pnpm test` (flow tests).
  - Files: `src/flow/researchFlow.ts`, `src/flow/researchFlow.test.ts`, `src/node/testUtil.ts`.
  - Done: `stubFetch` auto-answers decompose prompts as atomic and records them in `decomposePrompts`. Flaky `InitNode` breadth-first test fixed with distinct slugs.
  - Scope: M

- [x] Task 8: Report anchoring
  - Acceptance:
    - `findingToItem` carries `rootQuery`; single-call, map and reduce prompts list the original questions and group findings per root in command-line order, with the answer-each-question and weak-evidence instructions.
    - One root answers directly; several roots give one top-level section each.
    - A tiny `LLM_CONTEXT_TOKENS` forces map-reduce on a decomposed run without exceeding the budget; `## Sources` is unchanged.
  - Verify: prompt and mapReduce unit tests; a report node test with several roots.
  - Files: `src/lib/prompt.ts`, `src/lib/mapReduce.ts`, `src/node/ReportNode.ts`, `src/lib/phase3.test.ts`, `src/node/nodes.test.ts`.
  - Scope: M

**Status (182 tests passing, uncommitted):** Tasks 1–8 done. Smoke test on the ADB query is still pending (user).

**Checkpoint 3:** `pnpm build && pnpm test` green; every success criterion of the spec has a test; manual smoke test with real keys on the ADB example query. Review with the human.

## Phase 4: Docs

- [x] Task 9: Docs, spec fold-in and archive
  - Acceptance:
    - `README.md`, `USAGE`, `AGENTS.md` (state version 5, defaults, layout), and `SPEC.md` (flow, queue semantics, prompts, report, state, success criteria) describe the feature.
    - `spec/archived/SPEC-decompose.md` is `Status: implemented` and moved to `spec/archived/`; plan and todo moved to `tasks/archived/decompose-plan.md` and `decompose-todo.md`, with this list checked off.
  - Verify: read-through; `grep -n "version: 4\|version 4" SPEC.md README.md AGENTS.md src` shows nothing stale; `pnpm build && pnpm test`.
  - Files: `README.md`, `SPEC.md`, `AGENTS.md`, `src/struct/Command.ts`, the spec, plan and todo files.
  - Scope: M

**Final checkpoint:** `pnpm build && pnpm test` green.
