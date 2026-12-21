# Todo: Next minor version (done)

Plan: `tasks/archived/depthfirst-plan.md`. Specs: `spec/archived/SPEC-depth-first.md`, `spec/archived/SPEC-review-preview.md`. Keep `pnpm test` green after every task.

## Depth-first

- [x] Task 1: `Config.breadthFirst` and state version 4
  - Acceptance: `Config.parse({})` gives `breadthFirst: false`; non-boolean fails; `ResearchState.start` writes `version: 4`; `parse` rejects version 3 with the "older version" error; a version 4 file without a boolean `breadthFirst` is rejected; all version 3 fixtures updated.
  - Verify: `pnpm test` (struct tests for Config and ResearchState, store tests).
  - Files: `src/struct/Config.ts`, `src/struct/ResearchState.ts`, `src/struct/*.test.ts`, `src/node/testUtil.ts`, `src/lib/store.test.ts`.

- [x] Task 2: `--breadth-first` flag
  - Acceptance: `new` without the flag gives no override (so false); with it, `overrides.breadthFirst === true` and the saved config has `breadthFirst: true`; `resume` with the flag fails with a clear error; `USAGE` documents it.
  - Verify: `Command.parse` unit tests; a test that `new` saves the right config.
  - Files: `src/struct/Command.ts`, `src/struct/command.test.ts` (or the existing Command test file), `src/node/InitNode.ts` and/or `src/index.ts` only if the override is not already applied generically.

- [x] Task 3: Order in `EnqueueNode`
  - Acceptance: depth-first `[B]` + `[a1, a2]` gives `[a1, a2, B]`; breadth-first gives `[B, a1, a2]`; `end` clears the queue before adding; explored set and `finish`/`continue` unchanged; parents set correctly.
  - Verify: unit tests in `src/node/nodes.test.ts` for both orders, `stop` and `end`.
  - Files: `src/node/EnqueueNode.ts`, `src/node/nodes.test.ts`.

- [x] Task 4: Flow integration test for both orders
  - Acceptance: with stubbed fetch and a scripted reader, the explored order is `A, a1, x, a2, B` in depth-first and `A, B, a1, a2, x` in breadth-first; `stop` backtracks; resume keeps the saved order; prompt parents are correct.
  - Verify: `pnpm test`.
  - Files: the existing flow/integration test file (find with `grep -l researchFlow src/**/*.test.ts`), `src/node/testUtil.ts` if helpers are needed.

**Checkpoint A:** `pnpm build && pnpm test` green; review with the human.

## Review preview

- [x] Task 5: Preview rendering in `review.ts`
  - Acceptance: `PREVIEW_SUMMARY_WORDS = 100`; summaries over 100 words are cut to the first 100 words plus ` …`, shorter ones are untouched; the console message and the review file follow the layouts in the spec, with blank-line sections; summary lines in the file are `# `-prefixed (blank lines become `#`); `(none)` still shown for an empty list; `reviewMessage` and `renderReviewFile` take a typed object.
  - Verify: unit tests in `src/lib/phase2.test.ts` (or a new `review.test.ts`), including `parseReviewFile(renderReviewFile(...))` returning only the recommended queries with a hostile summary (blank lines, `#`, query-like text).
  - Files: `src/lib/review.ts`, `src/lib/phase2.test.ts`.

- [x] Task 6: Feed the preview from `ReviewQueriesNode`
  - Acceptance: `prep` passes `pendingReview.item.query` and `pendingReview.finding.summary`; the node writes the new file and shows the new message; behavior after `done`/`stop`/`end` unchanged.
  - Verify: node tests in `src/node/nodes.test.ts` checking the written file and the prompt text passed to `ask`.
  - Files: `src/node/ReviewQueriesNode.ts`, `src/node/nodes.test.ts`.

**Checkpoint B:** `pnpm build && pnpm test` green; inspect a generated `next-queries.conf` by hand.

## Docs

- [x] Task 7: Docs and spec fold-in
  - Acceptance: `README.md` describes depth-first default, `--breadth-first`, state version 4 and the new preview; its intro no longer says only breadth-first; `SPEC.md` is bumped to the next version label and updated (queue semantics, flow table, review format, `ResearchState` version, success criteria); both delta specs are marked `Status: implemented`.
  - Verify: read-through; `pnpm test`; `grep -n "version: 3\|breadth" SPEC.md README.md` shows nothing stale.
  - Files: `README.md`, `SPEC.md`, `spec/archived/SPEC-depth-first.md`, `spec/archived/SPEC-review-preview.md`.

**Final checkpoint:** `pnpm build && pnpm test` green; manual smoke test with real keys.
