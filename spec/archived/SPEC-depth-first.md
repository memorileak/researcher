# Spec Delta: Depth-first research (default)

Status: implemented

Base: SPEC.md (V1, queue semantics and flow). Next minor version, change 1 of 2. Change 2 is SPEC-review-preview.md.

## Objective

Let the user choose the exploration order. Depth-first becomes the default: after reviewing a query, its follow-up queries are explored before the remaining older queries. `--breadth-first` restores the current FIFO behavior.

## Current Behavior

- The queue is FIFO. `PickQueryNode` takes `queue.shift()`, and `EnqueueNode` appends the reviewed queries with `queue.push()`. This is breadth-first (SPEC.md, "Queue semantics").
- There is no flag or config field for the order.

## New Behavior

- New flag `--breadth-first` (boolean) on `new` and `resume`. Without it the order is depth-first.
- New config field `Config.breadthFirst: boolean`, default `false`, saved in `state.json` under `config`. Provider settings stay env-only. The state schema version becomes 4 (see below).
- `PickQueryNode` is unchanged: it always takes `queue[0]`.
- `EnqueueNode` decides where new items go:
  - breadth-first: append to the end, in the order listed (as today);
  - depth-first: insert at the front, keeping the listed order, so the first listed query is picked next. Example: queue `[B]`, user lists `[a1, a2]` -> queue `[a1, a2, B]`.
- Each queue item still carries its own parent query and parent summary. In depth-first, `a1`'s children are explored before `a2` is picked, and the `a2` prompt still shows the parent as the query that produced it, not `a1`.
- Review commands, with the new order:
  - `done`: as above.
  - `stop`: adds nothing. Depth-first then continues with the next item in the queue, which is the sibling or an older branch (backtracking).
  - `end`: drops the whole queue and writes the report, unchanged.
- Multiple initial queries (`--query A --query B`): depth-first explores A's whole subtree before B. Breadth-first is unchanged.
- The loop still ends only when the queue is empty. Duplicates the user lists are still explored again.
- The order is fixed when the run starts. `resume` always continues with the saved order. `--breadth-first` is accepted only on `new`; passing it to `resume` fails at startup with a clear error (no silent ignore).
- State `version` is bumped from 3 to 4. `ResearchState.parse` rejects version 3 and older files with the existing "older version; start a new research" error. There is no migration. `Config.breadthFirst` is written on every new run, and a version 4 file without a boolean `breadthFirst` is invalid.
- There is no depth limit, so a depth-first run can keep going down one branch as long as the user lists queries. The user ends it with `stop` or `end`.

## Success Criteria

1. `new --query X` without `--breadth-first` saves `config.breadthFirst: false`. With it, `true`.
2. Depth-first: queue `[B]`, reviewed list `[a1, a2]` gives queue `[a1, a2, B]`. Breadth-first gives `[B, a1, a2]`.
3. Depth-first end-to-end (stubbed fetch and scripted review): exploration order for A -> [a1, a2], a1 -> [x], B is `A, a1, x, a2, B`. Breadth-first on the same script is `A, B, a1, a2, x`.
4. Depth-first `stop` continues with the next queue item. `end` still writes the report with the queue dropped.
5. `resume` keeps the saved order. `resume --breadth-first` fails with a clear error.
   5a. `ResearchState.start` writes `version: 4`. A version 3 `state.json` is rejected on load with the older-version error. Existing tests and fixtures that use version 3 are updated.
6. Prompts keep the correct parent query and summary for every item in both orders.
7. `USAGE`, `README.md`, `SPEC.md` (after it ships) and tests are updated together. `pnpm build` and `pnpm test` pass.

## Boundaries

Deltas only; everything else inherits from SPEC.md.

- Decided: the state `version` bump to 4 is approved. No migration of old runs.
- Never: edit `src/lib/pocketflow.ts`; change the flow topology (the node graph stays the same).

## Out of Scope (Deferred)

- Changing the order of a run on `resume` (either direction): the order is fixed at the start.
- A `--depth-first` flag: depth-first is the default, so it is not needed.
- A maximum depth or a depth indicator in prompts: no limit is requested.
- Per-run mixing of orders: one order per run.

## Open Questions

None. Decided after review: bump the state version to 4 and reject old runs; resume keeps the order from the start of the run.
