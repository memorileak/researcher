# Spec Delta: `stop` and `end` review commands

Status: implemented

## Objective

Give the user two more answers at the review prompt, so they can prune one line of research or end the whole run without Ctrl-C.

## Current Behavior

SPEC.md "Review file" section: the agent writes `next-queries.conf` and waits. Input `done` (case-insensitive, trimmed) continues; anything else re-prompts. After `done` the file is re-read and its queries are enqueued. SPEC.md lists in-flow early stop as deferred; this delta promotes it.

## New Behavior

The review prompt accepts three commands, case-insensitive and trimmed. Anything else re-prompts.

| Command | Effect                                                                                                                                                                          |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `done`  | Unchanged. Re-read the file and enqueue its queries.                                                                                                                            |
| `stop`  | Stop this branch. Ignore the file and add no queries for the current query. Queries already in the queue are explored. If the queue is empty, go to the report (existing rule). |
| `end`   | End the research. Ignore the file, add no queries, and drop everything in the queue. Go straight to the report.                                                                 |

Details:

- The current finding (summary, background, sources) is already committed before review, so it appears in the report under both `stop` and `end`.
- Dropped queue items are not explored and not listed in the report. They are removed from `state.json`, and `status` becomes `reporting` before the report is written, so a crash or resume continues to the report and does not restart exploration.
- With `stop`, queries from the file are not added to the explored set, so they can be proposed again by another branch.
- Neither command re-reads the file.
- The prompt text lists the three commands. `ReviewQueriesNode` returns the chosen command, and `EnqueueNode` acts on it. The flow topology (edges) stays the same: `enqueue` already goes to `continue` or `finish`.
- No state schema change (queue, `status`, and `pendingReview` already express the result), so the state version stays 3.
- No confirmation for `end`; the user typed it deliberately.
- The report does not mention an early end or the number of skipped queries.

## Success Criteria

- `stop` with a non-empty queue: no new items queued, the next queued query is explored, and the edited file is ignored.
- `stop` with an empty queue: the report is generated.
- `end` with a non-empty queue: queue emptied, no further search or summary calls, report generated, `status: "done"` at the end.
- After `end` and a crash before the report finishes, `resume` goes to the report without any search call.
- `STOP`, `End` (case and spaces) work; an unknown word re-prompts and the three commands are listed.
- `done` behavior is unchanged, including duplicates being explored again.
- Tests: unit tests for command parsing and `EnqueueNode` per command; flow tests for `stop` (queue continues), `end` (queue skipped), and resume after `end`.

## Boundaries

- Ask first: adding a confirmation prompt for `end`, or further commands (e.g. `skip <n>`).
- Never: change the flow topology, the state schema, or vendored `pocketflow.ts`.

## Out of Scope (Deferred)

- Dropping or reordering individual queue items from the prompt: the review file already edits new queries.
- `end` while a query is being searched or summarized: Ctrl-C and `resume` cover it.

## Decisions

- `end` asks for no confirmation.
- The report does not say it ended early.
