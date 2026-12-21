# Spec Delta: Query decomposition

Status: implemented

Base: SPEC.md (V1.1: flow, queue semantics, prompts, report). One change.

## Objective

A compound query such as "In ADB Procurement Plan what is Package Evaluation Method: QCBS, QBS, CQS, LCS, FBS, ICS, Lowest Evaluated Substantially Responsive Bid, Merit Point Criteria?" gives a diffuse Brave result set and a summary that does not cover each value. Break such a query into focused sub-queries ("QCBS Package Evaluation Method ADB Procurement Plan", ...), research each one with the existing loop, and write the final report so that it answers the original question.

- **User:** the same desk researcher. They keep control: every decomposition is shown for review before any search runs.
- **Decided in discussion:**
  - Decompose every queue item, not only the first. One extra LLM call per item is accepted.
  - The roll-up into an answer for the original query is done by the existing `ReportNode`, anchored to the original query. There is no new per-query roll-up node.
  - Sub-queries get follow-up recommendations like any other query.
  - The decomposition review always prompts.
  - `maxSubQueries` defaults to 10.

## Current Behavior

- `PickQueryNode` takes `queue[0]` and the item goes straight to `SearchNode` as written, however compound it is (SPEC.md, Flow).
- `QueueItem` has `query`, `parentQuery`, `parentSummary`. `Finding` has no link to the question the user originally asked.
- The report prompt receives all findings in exploration order, with no notion of which original query they serve.
- State `version` is 4.

## New Behavior

### Flow

New nodes: `DecomposeNode`, `ReviewSubQueriesNode`, `EnqueueSubQueriesNode`. The existing nodes are otherwise unchanged.

```
InitNode ─► PickQueryNode ─► DecomposeNode ─┬─ "search" ─► SearchNode ─► SummarizeNode ─► ReviewQueriesNode ─► EnqueueNode ─┐
               ▲                            │                                                                              │
               │                            └─ "split"  ─► ReviewSubQueriesNode ─► EnqueueSubQueriesNode ─┐                │
               │                                                                                         │                │
               └─────────────── "continue" (queue not empty) ────────────────────────────────────────────┴────────────────┤
                                                                                                         "finish" (queue empty)
                                                                              ReportNode ◄───────────────────────────────┘
```

| Node                     | Job                                                                                                                                                                                                                                        | Action out                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `DecomposeNode`          | One LLM call for `shared.current`. Atomic: nothing changes. Compound: set `pendingDecomposition = {item, subQueries}` and **save state**. Skipped (always `search`) when `config.decompose` is off or `item.decomposed` is true.          | `search` (atomic, skipped) / `split` (compound)                                                                        |
| `ReviewSubQueriesNode`   | Write `next-queries.conf` with the proposed sub-queries as plain lines, show the compound query, prompt, wait for `done`/`stop`/`end`, parse the file on `done`. Same file format and parser as `ReviewQueriesNode`.                       | default                                                                                                                |
| `EnqueueSubQueriesNode`  | Turn the reviewed sub-queries into queue items (see Queue items), add them to the queue and the explored set, clear `pendingDecomposition`. **Save state.**                                                                                | `continue` (queue not empty) / `finish` (queue empty)                                                                  |
| `InitNode` (resume)      | Adds one action: `review-split` when `pendingDecomposition` is set (goes to `ReviewSubQueriesNode`). `pendingReview` and `pendingDecomposition` are never both set.                                                                        | adds `review-split`                                                                                                    |

`PickQueryNode` now goes to `DecomposeNode` instead of `SearchNode`. Nothing else in the flow changes.

### Decompose step

- Input to the prompt: the item's query, its `rootQuery` when different from the query, and `maxSubQueries`.
- Output, JSON only: `{"atomic": boolean, "subQueries": string[]}`.
- The prompt must say:
  - Return `atomic: true` and an empty list when the query is already one focused question.
  - Otherwise return one sub-query per distinct value, item or aspect.
  - Each sub-query must be self-contained and repeat the shared context of the original, e.g. "QCBS Package Evaluation Method ADB Procurement Plan".
  - Return at most `maxSubQueries`.
  - Do not answer the query.
- Parsing, no silent fallback:
  - `atomic: true` requires an empty `subQueries`.
  - `atomic: false` requires at least 1 non-blank string; zero is an error. Exactly one sub-query is a rewrite, not a decomposition, so `Decomposition.parse` treats it as atomic: the result is `atomic: true` with an empty list, and the query is searched as written. This is a defined rule, not a fallback for malformed replies.
  - A parse failure throws with trace context.
- The limit `maxSubQueries` is enforced by the prompt only, like the other word and count limits. The user's edited list is not capped.
- A compound item is not searched and produces no `Finding`. Its sub-queries replace it.
- On resume after a crash between pick and the saved decomposition, the item is re-picked and decomposed again. This is the single in-flight step.

### Queue items and ordering

- `QueueItem` gets three fields:
  - `rootQuery: string`: the original query the user gave on the command line that this item serves.
  - `decomposed: boolean`: true for items created by decomposition.
  - `splitFrom: string`: the compound query this item was split from, empty unless created by decomposition.
- Roots (from `new --query`): `rootQuery` = the query, `decomposed` = false.
- Follow-ups from `EnqueueNode` (including queries the user adds or edits): `rootQuery` = the parent item's `rootQuery`, `decomposed` = false. Follow-ups are decomposed again when picked.
- Sub-queries from `EnqueueSubQueriesNode`: `rootQuery` = the compound item's `rootQuery`, `decomposed` = true, `splitFrom` = the compound query, and `parentQuery` and `parentSummary` inherited unchanged from the compound item (both empty for a compound root). A compound query has no summary of its own, so it is never used as `parentQuery`.
- `decomposed: true` items skip `DecomposeNode`, so a split happens at most once per item and cannot loop. Their own follow-ups have `decomposed: false`.
- Placement follows `config.breadthFirst`, as in EnqueueNode: depth-first inserts at the front in the listed order, breadth-first appends. Example (depth-first): queue `[B]`, sub-queries `[s1, s2]` gives `[s1, s2, B]`.
- Sub-queries are added to the explored set. The compound query is already explored. The duplicate rule is unchanged: a listed query that is already explored is deliberate and is explored again.

### Review commands (decomposition review)

The review always prompts. There is no auto-accept.

- `done`: the file's queries become the sub-queries. An empty list adds nothing, and the queue is still explored.
- `stop`: ignore the file and add nothing. The compound query is dropped without being searched. The queue is still explored.
- `end`: drop the whole queue and go to the report.
- Input is case-insensitive and trimmed. Anything else re-prompts.

If the queue is empty after enqueueing, `EnqueueSubQueriesNode` sets `status: "reporting"` and returns `finish`, as `EnqueueNode` does. A run can therefore reach the report with no findings (for example, the only root is compound and the user answers `stop`). `ReportNode` then fails loudly with "No findings to report". State stays valid, and the user starts a new run.

### Review file (decomposition)

Same format as `next-queries.conf` in SPEC.md, with different comment sections:

```
# Compound query: The query that was decomposed
#
# Original question: The rootQuery (only when different from the compound query)
#
# The query was split into the following sub-queries, one per distinct value or aspect:
# 1. Sub-query 1
# 2. Sub-query 2
#
# Already explored queries:
# - Explored query A
#
# Edit the list below. One query per line. Lines starting with '#' are ignored.
# An empty list adds nothing; queued queries are still explored.
Sub-query 1
Sub-query 2
```

The console message names the compound query and the file, and asks for `done`, `stop` or `end`, as the follow-up review does.

### Prompt change (`SummarizeNode`)

- When `rootQuery` differs from the current query, the prompt includes: "This query is part of the research question: `<rootQuery>`", so a focused sub-query is summarized with the original context in view.
- The parent section (parent query and parent summary) is shown when `parentSummary` is non-empty, as today. It is unchanged for follow-ups, and a sub-query of a follow-up inherits it.
- When `splitFrom` is set, the prompt also includes: "This query was split from: `<splitFrom>`". It is shown even when the parent section is absent, and is omitted when `splitFrom` equals `rootQuery` (a compound root), to avoid repeating the original-question line.

### Report anchoring (`ReportNode`)

- `Finding` gets `rootQuery`. `findingToItem` carries it into the report items.
- The report prompt (single call and the map and reduce prompts) lists the original questions and groups findings under the root they serve, within each group in exploration order. It tells the LLM to answer each original question, using the findings of its sub-queries, and to say where the evidence is weak or missing.
- One root: the report answers that question directly. Several roots: one top-level section per original question, in the order given on the command line.
- Map-reduce keeps the root on each item. Batching stays in exploration order. Partial reports must keep the original-question framing so the reduce step can merge them.
- The `## Sources` section is unchanged: built by code, grouped by explored query, not counted in `maxFinalReportWords`.
- With many sub-queries, more runs will exceed the input budget and use map-reduce. The budget rule is unchanged.

### Config, flags and state

- `Config.maxSubQueries`: positive integer, default 10. Flag `--max-sub-queries <n>`.
- `Config.decompose`: boolean, default `true`. Flags `--decompose | --no-decompose` (same style as `--enrich | --no-enrich`; both given is an error). A run with `--no-decompose` never calls `DecomposeNode`'s LLM and behaves as today, except that findings still carry `rootQuery`.
- Both fields are saved in `state.json` under `config`. On `resume` the flags override the saved value for the rest of the run and are saved, like the other parameters. The startup fit check (`assertBudget`) is unchanged: the decompose prompt is small and not the largest prompt.
- State `version` becomes 5. `ResearchState.parse` rejects version 4 and older with the existing "older version; start a new research" error. There is no migration.
- State additions:
  - `QueueItem.rootQuery`, `QueueItem.decomposed`.
  - `Finding.rootQuery`.
  - New class `PendingDecomposition {item: QueueItem; subQueries: string[]}`, and `ResearchState.pendingDecomposition: PendingDecomposition | undefined`, serialized as `null` when absent.
- Resume points added to SPEC.md:
  - `pendingDecomposition` set: resume goes to `ReviewSubQueriesNode`. The decompose LLM call is not repeated.
  - Crash after pick, before the decomposition is saved: resume re-picks and re-decomposes the item.
- `Shared` gets no new persisted data. `shared.nextQueries` and `shared.reviewCommand` are reused by the sub-query review.

## Success Criteria

1. The example query is decomposed (stubbed LLM) into one sub-query per listed value. The review file lists them as plain lines and shows the compound query and original question as `#` comments. The compound query is not searched.
2. Atomic query: `DecomposeNode` returns `search`, no pending decomposition is saved, and the rest of the flow behaves as before.
3. `decomposed: true` items and runs with `--no-decompose` never call the decompose LLM. A decomposed item is never decomposed again.
4. Decompose response parsing: valid atomic, valid compound, `atomic: true` with a non-empty list, `atomic: false` with 0 sub-queries (error), `atomic: false` with exactly 1 sub-query (treated as atomic), blank entries, missing fields and non-JSON all behave as specified (errors carry trace context).
5. After `DecomposeNode` returns `split`, `state.json` holds `pendingDecomposition`, and the item is not in the queue. Killing the process and running `resume` goes to the sub-query review without another decompose call.
6. Sub-query review: `done` enqueues the edited list, `stop` adds nothing, `end` drops the queue and reports, an empty list adds nothing, and the explored set contains the added sub-queries. Depth-first gives `[s1, s2, B]` from `[B]` and `[s1, s2]`. Breadth-first gives `[B, s1, s2]`.
7. Sub-queries carry `rootQuery` of the compound item, `decomposed: true`, `splitFrom` = the compound query, and the compound item's `parentQuery` and `parentSummary` unchanged. Follow-ups from a sub-query carry the same `rootQuery` and `decomposed: false`, and are decomposed when picked.
8. The summary prompt of a sub-query has the original-question line, the "split from" line (unless the compound query is the root), and the parent section only if the compound item had a parent summary. A root query's prompt has none of these. A follow-up's prompt has the parent section and, when its root differs from it, the original-question line.
9. End to end (stubbed fetch and scripted review): a compound root, split into 3 sub-queries, each with one follow-up, produces the expected exploration order in both depth-first and breadth-first, and a report whose prompt lists the original question with all findings grouped under it.
10. Several roots: the report prompt groups findings per root, in command-line order. The map and reduce prompts keep the grouping, and a tiny `LLM_CONTEXT_TOKENS` forces map-reduce on a decomposed run without exceeding the budget.
11. A run that reaches the report with no findings (compound root, `stop`) fails with "No findings to report" and leaves a valid state.
12. `maxSubQueries` defaults to 10 and `decompose` to true. Invalid values fail at startup. `--decompose` with `--no-decompose` fails. Both are saved in state and can be overridden on `resume`.
13. `ResearchState.start` writes `version: 5`. A version 4 file is rejected. Existing tests and fixtures that use version 4 are updated.
14. `USAGE`, `README.md`, `AGENTS.md` (version, defaults, layout), `SPEC.md` (after it ships) and tests are updated together. `pnpm build` and `pnpm test` pass.

## Boundaries

Deltas only; everything else inherits from SPEC.md.

- Decided: the state `version` bump to 5, with no migration, and the flow topology change (three new nodes, one new `InitNode` action) are approved by this spec.
- Always: parse the decompose reply into a class (`Decomposition`) with `new()`/`parse()`, use `unhappy` with trace context, and save state at `DecomposeNode` (on split) and `EnqueueSubQueriesNode`.
- Ask first: any extra LLM call besides the decompose call, or any change to how a root query is run on the command line.
- Never: edit `src/lib/pocketflow.ts`; search a compound query that was split; skip the decomposition review; dedupe or cap user-edited sub-query lists; silently treat a malformed decompose reply as atomic (only the defined one-sub-query rule yields atomic).

## Out of Scope (Deferred)

- A per-root "answer" node that rolls sub-findings up before the report (option A in the discussion): the report anchoring is enough for now. Revisit if one run has many roots or a checkpoint answer is wanted.
- A decomposition depth limit above one level: sub-queries are not split again, and follow-ups are split only once each when picked.
- Auto-accepting small decompositions or skipping the review: it always prompts.
- Running sub-queries in parallel: the flow stays sequential.
- Skipping the decompose call for follow-ups, or telling the follow-up recommender to emit atomic queries: every item is decomposed.
- Retrying the decompose call or recovering from a malformed reply: it fails loudly, and resume is the retry.
- Persisting a decomposition result so that a crash before the save does not repeat the call.
- Root-grouped Sources: Sources stay grouped by explored query.
- Brave 429 retry and backoff, although more searches per original query make it more likely: still deferred, see SPEC.md.

## Open Questions

None. Settled in review:

- A run with no findings fails loudly with "No findings to report" (Success Criterion 11).
- Both `--decompose` and `--no-decompose` are kept, mirroring `--enrich`.
- A decomposition with exactly one sub-query is treated as atomic.
