# Tasks: Tuned defaults and review commands

## Phase R: `stop` and `end` (SPEC-review-commands.md)

- [x] **R1: Parse review commands** (S)
  - Acceptance: `waitForReview(ask, message)` returns `"done" | "stop" | "end"` (case-insensitive, trimmed); unknown input re-prompts with a message listing the three commands; `reviewMessage` lists them.
  - Verify: unit tests in `lib/phase2.test.ts` (or review tests): each command, ` STOP `, unknown-then-valid; `pnpm test`.
  - Files: `src/lib/review.ts`, `src/lib/phase2.test.ts`

- [x] **R2: ReviewQueriesNode returns the command** (S)
  - Acceptance: `Shared.reviewCommand` set after review; for `stop`/`end` the file is not re-read and `nextQueries = []`; `done` unchanged.
  - Verify: node test per command (a garbage edited file is ignored on `stop`/`end`); `pnpm test`.
  - Files: `src/struct/Shared.ts`, `src/node/ReviewQueriesNode.ts`, `src/node/nodes.test.ts`, `src/node/testUtil.ts` (if needed)

- [x] **R3: EnqueueNode honors `end`** (S)
  - Acceptance: on `end`, queue is emptied, `status: "reporting"`, returns `finish`, saved in one write; `stop` leaves the queue and returns `continue` or `finish` by the existing rule; explored set unchanged for `stop`/`end`.
  - Verify: node tests for `stop` (non-empty queue, empty queue) and `end`; `pnpm test`.
  - Files: `src/node/EnqueueNode.ts`, `src/node/nodes.test.ts`

- [x] **R4: Flow tests** (S)
  - Acceptance: flow `stop` explores the queued query but adds none; flow `end` skips queued queries and writes a report that contains the current finding; resume after `end` (crash before report) goes to the report with no Brave call; the scripted ask can return `stop`/`end`.
  - Verify: `pnpm test`.
  - Files: `src/flow/researchFlow.test.ts`

### Checkpoint R
- [x] `pnpm test` and `pnpm build` clean
- [x] Human tries `stop` and `end` on a real run

## Phase D: Defaults (SPEC-tuned-defaults.md)

- [x] **D1: New defaults** (S)
  - Acceptance: `Config.parse({})` returns searchTopK 20, maxContextTokens 32768, maxSummaryWords 700, maxFinalReportWords 4500, others unchanged; ranges unchanged; startup budget check with defaults needs 34818; tests that assumed old defaults pass explicit flags.
  - Verify: `pnpm test`; a test asserting the full default set and the 34818 figure.
  - Files: `src/struct/Config.ts`, `src/struct/structs.test.ts`, other tests as needed

- [x] **D2: Docs** (XS)
  - Acceptance: `USAGE` in `Command.ts`, `README.md` (flag table, sizing rules, review commands, 34818), and `SPEC.md` show the new defaults and the `stop`/`end` commands (and the deferred "in-flow early stop" line is removed); both delta specs marked `Status: implemented`.
  - Verify: grep for old values (`16384`, `5000`, `500`, `18,134`) finds no stale defaults; `pnpm test`.
  - Files: `src/struct/Command.ts`, `README.md`, `SPEC.md`, `SPEC-*.md`

### Checkpoint D (final)
- [x] `pnpm test` and `pnpm build` clean
- [x] Human does a real run with defaults
