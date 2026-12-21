# Plan: Next minor version — depth-first default and review preview (done)

Specs (approved): `spec/archived/SPEC-depth-first.md`, `spec/archived/SPEC-review-preview.md`. Base: `SPEC.md`.

## Components and dependencies

```
Config.breadthFirst ─► Command (--breadth-first, rejected on resume) ─► index/InitNode (apply override on new)
        │
        └─► ResearchState version 4 ─► EnqueueNode (front vs. back insert) ─► flow integration test

review.ts (truncate, render) ─► ReviewQueriesNode.prep (supply query + summary)

Docs: USAGE, README, SPEC.md fold-in (after both ship)
```

The two changes are independent. Depth-first goes first because it carries the state schema bump. The preview is a separate slice after it. Order is fixed by the specs, so no flow topology change and `pocketflow.ts` is untouched.

## Slices

1. **Config + state v4 (foundation).** Add `Config.breadthFirst` (default false, must be boolean). Bump `ResearchState` to version 4 (`start`, `parse`, `toJSON`). Update fixtures and tests that use version 3.
2. **CLI flag.** `--breadth-first` boolean option. It maps to `overrides.breadthFirst = true` on `new`. On `resume` it fails with a clear error. Add to `USAGE`.
3. **Enqueue order.** `EnqueueNode` reads `state.config.breadthFirst`: push at the end (breadth) or `unshift` at the front keeping order (depth). `end` still clears the queue first.
4. **Depth-first integration test.** Scripted run proving the orders `A, a1, x, a2, B` (depth) and `A, B, a1, a2, x` (breadth), `stop` backtracking, and parents in prompts.
5. **Review preview (lib).** In `review.ts`: `PREVIEW_SUMMARY_WORDS = 100`, `truncateWords`, and new `reviewMessage` / `renderReviewFile` inputs (a typed object) that include current query and summary with blank-line sections.
6. **Review preview (node).** `ReviewQueriesNode.prep` supplies query and summary from `pendingReview`. Tests that `parseReviewFile` never returns summary lines.
7. **Docs.** README (usage, the "breadth-first" intro line, preview), `USAGE`. After the shipped code passes, fold both deltas into `SPEC.md` (bump to the next version label, update queue semantics, flow, review format, state version) and mark each delta `Status: implemented`.

## Risks

- **State bump breaks fixtures.** Version 3 literals may sit in test fixtures and `testUtil.ts`. Mitigation: grep `version` and `3` in tests during slice 1, and keep `pnpm test` green.
- **`unshift` with many items is O(n).** Queues are small, so this is fine.
- **Summary leaking into queries.** Every summary line in the file is prefixed with `# `. A test with query-like and blank lines covers it.
- **Depth-first without a limit can run long.** Accepted in the spec. The user ends with `stop` or `end`.

## Checkpoints

- After 1–2: `pnpm build && pnpm test` green; `new` writes version 4 and the right `breadthFirst`.
- After 3–4: the order tests pass for both modes.
- After 5–6: preview tests pass; a manual look at a generated `next-queries.conf`.
- After 7: full `pnpm test`; manual smoke test with real keys (not automated).
