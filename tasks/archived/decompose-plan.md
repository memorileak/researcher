# Implementation Plan: Query decomposition

Source spec: `SPEC-decompose.md` (approved). Base: `SPEC.md`.

## Overview

Every picked queue item goes through a new `DecomposeNode`. An atomic query is searched as today. A compound query is split into sub-queries, which the user reviews, and which replace it in the queue. Sub-queries are researched with the existing loop. `ReportNode` is anchored to the original (root) queries so the final report answers them.

## Architecture Decisions

- Data first. `rootQuery`, `decomposed` and `splitFrom` on `QueueItem`, `rootQuery` on `Finding`, config fields and state version 5 land in one step, with every existing fixture updated. Later tasks then build on a green base.
- Behavior-neutral first. After the data task, `rootQuery` is propagated (init, follow-ups, findings) but nothing reads it yet, so the flow behaves as today.
- Parse at the boundary: `Decomposition.parse` (class with `new()`/`parse()`) is the only place that interprets the LLM JSON. The one-sub-query rule lives there.
- The flow gains the new topology only when all three nodes exist (Task 6). Before that, nodes are built and unit-tested in isolation, so `pnpm test` stays green and no half-wired flow is ever run.
- `ReviewSubQueriesNode` reuses `parseReviewFile`, `shared.nextQueries` and `shared.reviewCommand`. Only the rendered comments and the console message differ.
- State is saved at `DecomposeNode` (on split) and `EnqueueSubQueriesNode`. `PickQueryNode` still only mutates memory.
- No edits to `src/lib/pocketflow.ts`.

## Dependency Graph

```
Task 1 (structs, config, state v5)
   ├── Task 2 (flag parsing)
   ├── Task 3 (rootQuery propagation + summarize prompt)
   ├── Task 4 (Decomposition + decompose prompt) ── Task 5 (DecomposeNode)
   │                                                   │
   │            Task 6a (review file + ReviewSubQueriesNode)
   │                                                   │
   │            Task 6b (EnqueueSubQueriesNode + InitNode resume) ── Task 7 (flow wiring + e2e)
   └── Task 8 (report anchoring, incl. map-reduce) ───────────────────┘
Task 9 (docs, fold-in, archive)
```

Tasks 2, 3, 4 and 8 depend only on Task 1 and can be done in any order after it.

## Task List

### Phase 1: Foundation (behavior unchanged)

- [ ] Task 1: Structs, config and state version 5
- [ ] Task 2: `--decompose`, `--no-decompose`, `--max-sub-queries` flags
- [ ] Task 3: Propagate `rootQuery`; summarize prompt context lines

### Checkpoint 1: Foundation

- [ ] `pnpm build && pnpm test` green; a run with the old flow works and findings carry `rootQuery`
- [ ] Review with the human

### Phase 2: Decomposition nodes (built in isolation)

- [ ] Task 4: `Decomposition` class and decompose prompt
- [ ] Task 5: `DecomposeNode`
- [ ] Task 6a: Sub-query review file and `ReviewSubQueriesNode`
- [ ] Task 6b: `EnqueueSubQueriesNode` and `InitNode` resume action

### Checkpoint 2: Nodes

- [ ] `pnpm build && pnpm test` green
- [ ] Review with the human before the flow is rewired

### Phase 3: Wire and anchor

- [ ] Task 7: Flow wiring and end-to-end test
- [ ] Task 8: Report anchoring (single call, map, reduce)

### Checkpoint 3: Feature complete

- [ ] All 14 success criteria of the spec are covered by tests
- [ ] Manual smoke test with real keys on the ADB example query
- [ ] Review with the human

### Phase 4: Docs

- [ ] Task 9: Docs, spec fold-in and archive

### Checkpoint: Complete

- [ ] `pnpm build && pnpm test` green; docs match code

## Risks and Mitigations

| Risk                                                                     | Impact | Mitigation                                                                         |
| ------------------------------------------------------------------------ | ------ | ---------------------------------------------------------------------------------- |
| Many fixtures use state version 4 or build `QueueItem`/`Finding` by hand | Med    | Task 1 changes `testUtil.ts` helpers first and fixes all fixtures in the same task |
| The LLM returns malformed JSON or ignores `maxSubQueries`                | Med    | Fail loudly (resume is the retry); the cap is prompt-only by spec                  |
| More searches per root raise Brave 429 chance (no retry)                 | Med    | Known limit, deferred in the spec; mention in the final summary                    |
| Report prompt grows with many roots and sub-queries                      | Med    | Map-reduce keeps root grouping; Task 8 tests a tiny `LLM_CONTEXT_TOKENS`           |
| Crash between pick and saved decomposition repeats the LLM call          | Low    | Accepted in the spec (single in-flight step)                                       |
| `pendingReview` and `pendingDecomposition` both set after a bug          | Med    | `InitNode` asserts they are never both set                                         |
| Every item decomposed makes each step cost one more LLM call             | Low    | Accepted by the user; `--no-decompose` is the opt-out                              |

## Open Questions

- None. The spec has no open questions.
