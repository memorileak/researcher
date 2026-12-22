# Todo: Zero-value struct fields

Plan: `tasks/plan.md`. Keep `pnpm build && pnpm test` green after every task.

## Phase 1: Safety net + leaf structs

- [x] 1. Characterization tests: zero-value `new()` and v5 state JSON round-trip (run on current code first)
- [x] 2. SearchResult, Finding, QueueItem zero-value (+ EnqueueNode param)
- [x] 3. Decomposition zero-value (+ DecomposeNode asserts)

### Checkpoint: Leaves

- [x] build + tests green; human review

## Phase 2: Pending + Config

- [x] 4. PendingReview, PendingDecomposition zero-value + `isPending()` (+ Review*/Enqueue* nodes)
- [x] 5. Config zero-value (+ SearchNode, ReportNode, InitNode asserts)

### Checkpoint: Pending/Config

- [x] build + tests green; human review

## Phase 3: Edge structs

- [x] 6. Command zero-value (+ InitNode)
- [x] 7. Env zero-value (+ brave.ts, ReportNode, InitNode, llm.ts)
- [x] 8. ChatRequest zero-value (+ http.ts, openaiChat, openaiResponses, anthropic)

### Checkpoint: Edges

- [x] build + tests green; human review

## Phase 4: Core state

- [x] 9. ResearchState zero-value (+ store.ts, nodes clearing pending)
- [x] 10. Shared zero-value (+ lib/shared.ts need* helpers, index.ts, testUtil.ts)

## Phase 5: Close-out

- [x] 11. Sweep leftover `| undefined` and narrowing asserts (grep gate)
- [x] 12. Docs (SPEC.md, AGENTS.md) and archive plan/todo

### Checkpoint: Complete

- [x] grep gates clean; full suite green; manual `new` + Ctrl-C + `resume` works
