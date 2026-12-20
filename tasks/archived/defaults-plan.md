# Implementation Plan: Tuned defaults and review commands

Status: complete. Both phases implemented and verified on real runs (119 tests passing, build clean).

Sources: `SPEC-tuned-defaults.md`, `SPEC-review-commands.md` (both approved). Tasks are tracked in `tasks/todo.md`. Earlier plans are archived as `tasks/v1-*`, `tasks/providers-*`.

## Overview

Two independent deltas. (R) `stop`/`end` review commands, a behavior change with tests. (D) New default values, a config and docs change. R goes first because it is riskier; D is mechanical and touches many existing tests.

## Architecture Decisions

- **R: a typed command, not strings.** `waitForDone` becomes `waitForReview`, returning `"done" | "stop" | "end"`. `ReviewQueriesNode` stores it in a new `shared.reviewCommand`, and for `stop`/`end` skips re-reading the file and sets `nextQueries = []`.
- **R: EnqueueNode acts on the command.** `end` empties the queue; `stop` leaves it. Both then use the existing rule: empty queue means `reporting`/`finish`. No flow edge changes, no state schema change (version stays 3).
- **R: crash safety.** `EnqueueNode` already saves state (queue, `status`, `pendingReview` cleared) in one write, so `end` persists as an empty queue plus `reporting`.
- **D: one source of truth.** Defaults live in `Config.parse`. `USAGE`, `README.md`, `SPEC.md` are updated to match. Tests that relied on old defaults pass explicit flags.
- **D: budget math.** New default needs `LLM_CONTEXT_TOKENS >= 34818`. Tests that use small contexts already pass explicit limits or will be given them.
- Defensive style from AGENTS.md applies.

## Dependency Graph

```
R1 review.ts: parse commands ─ R2 ReviewQueriesNode+Shared ─ R3 EnqueueNode ─ R4 flow tests + docs
D1 Config defaults + test fixes ─ D2 USAGE/README/SPEC docs
```

R and D are independent; R is built first.

## Risks and Mitigations

| Risk                                            | Impact | Mitigation                                                            |
| ----------------------------------------------- | ------ | --------------------------------------------------------------------- |
| New defaults break tests that assumed 500/16384 | Med    | D1 fixes them in the same task, with explicit flags                   |
| `end` drops queue, resume restarts exploration  | High   | R3/R4 test that resume after `end` goes to report with no search call |
| Min `LLM_CONTEXT_TOKENS` rises to ~35k          | Low    | Intended; README says how to lower `--max-context-tokens`             |
