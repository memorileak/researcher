# Spec: Researcher Agent — V1.1 (implemented)

## Objective

A CLI AI agent that researches a list of topics by depth-first (default) or breadth-first traversal of queries, with a human in the loop between iterations, and writes a final Markdown research report.

- **User:** a person doing desk research who wants LLM-assisted exploration but keeps control of which sub-queries get explored.
- **Core loop:** pick query → Brave search → LLM summary + recommended sub-queries → user edits/confirms the next queries in a text file → enqueue → repeat → final report.
- **Resumable:** state is dumped to JSON after every step that changes it, so a crash or Ctrl-C loses at most one in-flight step.

### Flow (PocketFlow)

```
InitNode ─► PickQueryNode ─► DecomposeNode ─┬─ "search" ─► SearchNode ─► SummarizeNode ─► ReviewQueriesNode ─► EnqueueNode ─┐
               ▲                            │                                                                               │
               │                            └─ "split"  ─► ReviewSubQueriesNode ─► EnqueueSubQueriesNode ──┐                │
               │                                                                                           │                │
               └─────────────── "continue" (queue not empty) ──────────────────────────────────────────────┴────────────────┤
                                                                                                            "finish" (queue empty)
                                                                              ReportNode ◄──────────────────────────────────┘
```

| Node                    | Job                                                                                                                                                                                                                                                                      | Action out                                                                                                                                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `InitNode`              | New research: build state from queries, explored set = initial queries, queue = initial queries. Resume: load and parse `state.json`.                                                                                                                                    | `pick` (no pending review) / `review` (pending review exists) / `review-split` (pending decomposition exists) / `finish` (queue empty or status `reporting`) / `exit` (done and report exists; goes to a small `EndNode`) |
| `PickQueryNode`         | Dequeue the first `QueueItem` into `shared.current`.                                                                                                                                                                                                                     | default                                                                                                                                                                                                                   |
| `DecomposeNode`         | One LLM call for `shared.current`. Atomic: nothing changes. Compound: set `pendingDecomposition` and **save state**; the item is not searched. Skipped when `config.decompose` is off or `item.decomposed` is true.                                                      | `search` / `split`                                                                                                                                                                                                        |
| `ReviewSubQueriesNode`  | Write `next-queries.conf` with the proposed sub-queries, prompt for `done`/`stop`/`end`, parse the file on `done`. Always prompts.                                                                                                                                       | default                                                                                                                                                                                                                   |
| `EnqueueSubQueriesNode` | Turn the reviewed sub-queries into queue items (see Query decomposition), add to queue and explored set, clear `pendingDecomposition`. **Save state.**                                                                                                                   | `continue` / `finish`                                                                                                                                                                                                     |
| `SearchNode`            | Brave Search API, top `searchTopK` results into `shared.current.results`.                                                                                                                                                                                                | default                                                                                                                                                                                                                   |
| `SummarizeNode`         | Build the prompt (parent query/summary, current query, results, explored queries). Call LLM for `{summary, background, recommendedQueries}` (`background` only when `enrich` is on). Append a `Finding`. Set `pendingReview`. **Save state.**                            | default                                                                                                                                                                                                                   |
| `ReviewQueriesNode`     | Write `next-queries.conf`, show the current query and its summary (first 100 words), prompt the user, wait for `done`, parse the file into `nextQueries`.                                                                                                                | default                                                                                                                                                                                                                   |
| `EnqueueNode`           | For each next query: add to the queue (with parent = the current query and summary) and to the explored set. Depth-first inserts them at the front in the listed order; breadth-first appends them. Clear `pendingReview`. **Save state.**                               | `continue` (queue non-empty after enqueueing) / `finish` (queue empty)                                                                                                                                                    |
| `ReportNode`            | Estimate the size of all summaries. If they fit the context budget, one LLM call writes the report body. Otherwise run the map-reduce step (see Report generation). Append the deterministic `## Sources` section, write `report.md`, mark state `done`. **Save state.** | end                                                                                                                                                                                                                       |

Queue semantics: the queue is taken from the front. Depth-first (default) inserts reviewed queries at the front, so a route is followed to its end before older queued queries (`[B]` + `[a1, a2]` gives `[a1, a2, B]`). `--breadth-first` (`new` only) appends them (FIFO). The order is `config.breadthFirst`, fixed for the run; `resume` rejects `--breadth-first`. There is no depth limit. See spec/archived/SPEC-depth-first.md. Each queue item carries its own parent query and parent summary, so the prompt does not need a lookup. Initial queries have an empty parent.

Duplicate rule: a query the user lists that is already explored is deliberate. It is enqueued and explored again. The explored set is a set, so adding it is a no-op, but the finding is stored again.

The loop ends only when the queue is empty, checked in `EnqueueNode` after enqueueing. An empty `nextQueries` adds nothing but does not stop: queries still in the queue keep being explored. (Revised after the first manual run; the earlier rule "an empty list stops everything" was wrong.) At the review prompt `stop` adds no queries for the current query (the queue keeps being explored) and `end` drops the whole queue and goes to the report; both ignore the file. See SPEC-review-commands.md. Ctrl-C and `resume <slug>` still work at any time.

### Query decomposition

Every picked item is decomposed unless `config.decompose` is off or the item has `decomposed: true`. See spec/archived/SPEC-decompose.md.

- **LLM reply**, JSON only: `{"atomic": boolean, "subQueries": string[]}`. The prompt gets the query, `rootQuery` when different, and `maxSubQueries`; it asks for self-contained sub-queries that repeat the shared context, and not to answer. `Decomposition` parsing fails on `atomic: true` with a non-empty list, `atomic: false` with an empty list, blank entries, missing fields or non-JSON. `atomic: false` with exactly one sub-query becomes atomic. `maxSubQueries` is enforced by the prompt only.
- A compound item is never searched and makes no `Finding`; its sub-queries replace it.
- **Sub-queries** get the compound item's `rootQuery`, `decomposed: true`, `splitFrom` = the compound query, and its `parentQuery`/`parentSummary` unchanged (the compound query is never a parent). Placement follows `breadthFirst`: depth-first `[B]` + `[s1, s2]` gives `[s1, s2, B]`. They join the explored set. Their follow-ups get `decomposed: false` and are decomposed when picked.
- **Review commands:** `done` uses the file (an empty list adds nothing), `stop` adds nothing and drops the compound query, `end` drops the queue and goes to the report. Case-insensitive; anything else re-prompts. The review file has `# Compound query:`, `# Original question:` (only when different) and the proposed sub-queries as comments, then the editable lines.
- **Summarize prompt:** an "original research question" line when `rootQuery` differs from the query; a "split from" line when `splitFrom` is set and differs from `rootQuery`; the parent section only when `parentSummary` is non-empty.
- **Resume:** `pendingDecomposition` set resumes at `ReviewSubQueriesNode` without another LLM call; a crash before it is saved re-decomposes the item.
- A run can reach the report with no findings (only root compound, `stop`); `ReportNode` fails with "No findings to report".
- `--decompose` / `--no-decompose` (default on) and `--max-sub-queries <n>` (default 10) are saved in `config` and can be overridden on `resume`.

### Shared data structure (`src/struct/`)

Parsed data structures are Zod schemas (Zod v4) with the same name as their inferred type: `export const X = z.object({...}); export type X = z.infer<typeof X>`. `X.parse(raw)` is the only way to build one from untrusted data and there is no `new()` or zero value for them. Boundary code calls `parseWith(at("Parse X"), X, raw)` (`src/lib/zod-parse.ts`), which throws a traced error with a readable message (`z.prettifyError`: one line per failing path). Absence is `null`, not a zero value: `pendingReview` and `pendingDecomposition` are `X | null` (a missing field in an old `state.json` also parses as `null`), and `Shared.state`, `Shared.env` and `Shared.current` are `| null` until set (`needState`, `needEnv`, `needCurrent` in `lib/shared.ts` assert them at the point of use). `llmMaxOutputTokens` and `ChatRequest.maxOutputTokens` are `0` when unset.

Runtime objects that are never parsed stay classes with public fields and `static new()` (zero-valued: `""`, `0`, `[]`, `{}`; never `undefined`): `Shared` and `ChatRequest`. `Shared.fetchFn` and `Shared.ask` are the only `| undefined` fields (functions, not data). A zero value must never reach use: code at the point of use asserts it is non-empty (`> 0`, `!== ""`).

`Config` defaults and ranges live in its schema (`Config.parse({})` is the defaults). `Env` is a schema over the raw environment record (keys such as `BRAVE_API_KEY`) that transforms to camelCase fields. `Command` is the schema of the parsed command line; `parseCommand(argv)` in `Command.ts` does the `node:util` `parseArgs` work and cross-flag checks.

```ts
// Schemas (z.infer types); fields listed, validation notes inline
Config {
  breadthFirst; searchTopK; maxContextTokens; maxSummaryWords; maxRecommendedQueries;
  maxFinalReportWords; maxBackgroundWords; enrich;
  decompose; // default true
  maxSubQueries; // default 10
}
QueueItem {
  query: string; // non-blank
  parentQuery: string;
  parentSummary: string;
  rootQuery: string; // non-blank; original command-line query served
  decomposed: boolean; // true for sub-queries: never split again
  splitFrom: string; // compound query it was split from, else ""
}
SearchResult { title: string; url: string /* non-blank */; snippets: string[] }
Finding {
  query; parentQuery; rootQuery; summary; background;
  results: SearchResult[];
  recommendedQueries: string[];
}
PendingReview { item: QueueItem; finding: Finding } // set after summarize, cleared (null) after enqueue
PendingDecomposition { item: QueueItem; subQueries: string[] } // set after a split, cleared (null) after EnqueueSubQueriesNode
Decomposition { atomic: boolean; subQueries: string[] } // LLM reply; one sub-query becomes atomic
ResearchState {
  // serialized to state.json as is (version: 5); key order is the order below
  version: 5; // parse rejects anything else
  slug: string;
  config: Config; // config.breadthFirst must be present
  queue: QueueItem[];
  explored: string[]; // array in JSON and in memory; markExplored adds each query once
  findings: Finding[];
  pendingReview: PendingReview | null;
  pendingDecomposition: PendingDecomposition | null; // never set together with pendingReview
  status: "running" | "reporting" | "done";
}
// Runtime class
class Shared {
  state: ResearchState | null;
  env: Env | null;
  current: QueueItem | null;
  results: SearchResult[];
  nextQueries: string[];
}
```

`Shared` is the PocketFlow shared store. Only `state` is persisted. `Env` holds API keys and base URLs, parsed once from `process.env`.

Resume points:

- `pendingReview` set, then crash during review: resume goes to `ReviewQueriesNode`. The Brave and LLM calls are not repeated.
- Crash after dequeue but before summarize: the item was not yet persisted as removed, because `PickQueryNode` mutates memory only and state is saved at `SummarizeNode`/`EnqueueNode`. Resume re-picks it.
- `status: "reporting"` (set by `EnqueueNode` when the queue is empty and the loop ends): resume goes straight to `ReportNode`, so a crash during the report step never resumes exploration.
- `status: "done"` and the report exists: resume prints the report path and exits (no restart of exploration). `status: "done"` but no report file: resume regenerates it.

### Prompt requirements (`SummarizeNode`)

- Ask for JSON output only: `{"summary": string, "background": string, "recommendedQueries": string[]}` (`background` omitted with `--no-enrich`). Only `summary` is passed to child queries; `background` is model knowledge, labelled "Background (model knowledge, not sourced):" in the report. It is parsed into `Finding` fields. A parse failure throws with trace context. No silent fallback.
- Summary is at most `maxSummaryWords` words. At most `maxRecommendedQueries` recommended queries.
- First query (empty parent): omit the parent section instead of printing empty placeholders.
- Otherwise include the parent query and parent summary.
- Include the full explored list with an instruction not to recommend duplicates.
- Include the numbered search results (title, URL, snippets).
- Word limits are enforced by the prompt only. No truncation, no re-prompt.

### Report generation (`ReportNode`)

**Sources.** The report ends with a `## Sources` section built by code, not by the LLM, so URLs are never hallucinated or lost in map-reduce. It is grouped by explored query (one subsection per finding, in exploration order) and lists each result as `- [title](url)`. A URL repeated across findings appears under each finding. The LLM is told not to invent URLs. The `maxFinalReportWords` limit applies to the LLM-written body; the Sources section is appended on top of it.

**Size estimation.** Token count is estimated from word count: `estimatedTokens = ceil(words × TOKENS_PER_WORD)`, with `TOKENS_PER_WORD = 1.5` (a conservative constant in `lib/tokens.ts`). Words are counted by splitting on whitespace.

**Budget.** `inputBudget = LLM_CONTEXT_TOKENS − estimatedTokens(maxFinalReportWords) − PROMPT_OVERHEAD_TOKENS`. `LLM_CONTEXT_TOKENS` is a new env var, required, because the context window cannot be discovered through the OpenAI-compatible API. `PROMPT_OVERHEAD_TOKENS` is a constant (1000) covering instructions and formatting. Startup fails if `inputBudget` is not positive.

**Anchoring.** `findingToItem` carries `rootQuery`. Report prompts (single, map, reduce) list the original questions and group notes under `## Notes for the original question: <root>` in exploration order, ask to answer each question from its notes and say where evidence is weak or missing. One root is answered directly; several roots get one top-level section each, in command-line order. Partials have no root and appear under "Condensed notes from earlier parts".

**Decision.** `estimatedTokens(all findings' query + summary text) ≤ inputBudget` → single call. Otherwise → map-reduce.

**Map-reduce** (pure functions in `lib/map-reduce.ts`, driven by `ReportNode`):

1. **Batch:** pack findings in exploration order into batches, each with `estimatedTokens ≤ inputBudget`. A single finding larger than the budget fails loudly (summaries are capped by `maxSummaryWords`, so this means a misconfiguration).
2. **Map:** one LLM call per batch produces a condensed partial report of at most `maxFinalReportWords` words, keeping the same Markdown structure.
3. **Reduce:** if all partials together fit `inputBudget`, one final LLM call merges them into the report body of at most `maxFinalReportWords` words. Otherwise, batch the partials and repeat the map step on them. Each round must shrink the total; a round that does not shrink the estimated size fails loudly, so there is no infinite loop.
4. Partial results are not persisted in V1. If the process dies during the report step, resume re-runs `ReportNode`.

### Review file format (`next-queries.conf`)

```
# Current query: The query these came from
#
# Summary:
# First 100 words of the summary ...
#
# The following are the recommended queries to explore further:
# 1. Recommended Query 1
# 2. Recommended Query 2
#
# Already explored queries:
# - Explored query A
#
# Edit the list below. One query per line. Lines starting with '#' are ignored.
# An empty list adds no new queries; queued queries are still explored.
Recommended Query 1
Recommended Query 2
```

The summary is cut to 100 words (` …` appended) and every line is a `#` comment, so it never becomes a query. The console message shows the same query and summary, with a blank line between sections. See spec/archived/SPEC-review-preview.md. The file is pre-filled with recommended queries as plain lines, so deleting or editing lines is enough. The console shows the message from the request ("Please edit them as needed in the file `<file>`... type 'done'"). Input `done`, `stop` or `end` (case-insensitive, trimmed) is accepted; anything else re-prompts. The file is re-read only after `done`; `stop` and `end` ignore it. Blank lines and `#` lines are ignored, and other lines are trimmed.

## Tech Stack

- TypeScript (`typescript` ^7), Node.js ESM (`"type": "module"`, `module: nodenext`), pnpm.
- PocketFlow TS: the vendored `src/lib/pocketflow.ts`.
- `unhappy` (v2) for all error handling and `zod` (v4) for parsing and the data structures.
- Brave Search API (`GET https://api.search.brave.com/res/v1/llm/context?q=&maximum_number_of_urls=&maximum_number_of_tokens=`, header `X-Subscription-Token`) via native `fetch`.
- LLM: OpenAI-compatible `POST {baseUrl}/chat/completions` via native `fetch`.
- User input: `node:readline/promises`.
- New dependencies: only `@types/node` (dev). No SDKs, no test framework.

Env vars: `BRAVE_API_KEY` (required), `LLM_API_KEY` (required), `LLM_PROVIDER` (`openai` default, `openrouter`, `anthropic`, `ghcp`), `LLM_API_STYLE` (`chat`|`responses`), `LLM_MAX_OUTPUT_TOKENS` (Anthropic default 16384), `LLM_EXTRA_HEADERS` (JSON, merged over preset headers), `LLM_BASE_URL` (default from the provider preset), `LLM_MODEL` (required), `LLM_CONTEXT_TOKENS` (required, positive integer: the model's context window), `RESEARCH_DIR` is not supported in V1. Data root is fixed at `./data`.

## Commands

```
Install: pnpm install
Build:   pnpm build                       # node ./script/build.js (tsc -> dist/; tsc -p tsconfig.test.json -> dist-test/)
Format:  pnpm exec prettier --write .
Test:    pnpm test                        # build (dist/ and dist-test/), chkassrt, then node --test "dist-test/**/*.test.js"
Run new: node dist/index.js new --query "Financing in Development Bank" --query "How Procurement and Contracting works in Development Bank" [--slug my-slug] [--breadth-first]
Resume:  node dist/index.js resume <slug>
Params:  --search-top-k 20 --max-summary-words 700 --max-recommended-queries 5 --max-final-report-words 4500
```

- `new` without `--slug` derives the slug from the first query (kebab-case, lowercase, max 50 chars, plus a short timestamp suffix to avoid collision). `new` fails if `data/<slug>/state.json` already exists.
- On `resume`, the saved config is used. Param flags passed with `resume` override it for the remaining run and are saved.

## Project Structure

```
src/index.ts          → CLI entry: parse args/env, build Shared, run the flow, top-level catch (errmsg)
src/flow/             → research-flow.ts: wires the nodes (kebab-case file names)
src/node/             → one file per node (InitNode, PickQueryNode, SearchNode, SummarizeNode,
                        DecomposeNode, ReviewSubQueriesNode, EnqueueSubQueriesNode, ReviewQueriesNode, EnqueueNode, ReportNode), PascalCase file names
src/lib/              → pocketflow.ts (vendored, do not edit), brave.ts, llm.ts, tokens.ts, map-reduce.ts, store.ts (kebab-case file names)
                        (state/review/report file I/O), prompt.ts (prompt builders), cli.ts (arg parsing, readline)
src/struct/           → Zod schemas above (Shared is a class), PascalCase file names
data/<slug>/          → state.json, next-queries.conf, report.md   (gitignored, runtime output)
script/build.js       → build script
SPEC.md               → this file
```

## Code Style

Follows AGENTS.md (defensive programming with `unhappy`, linear code) and `.prettierrc.yaml` (2 spaces, double quotes, semicolons, no bracket spacing, trailing commas, 80 columns).

```ts
export class EnqueueNode extends Node<Shared> {
  async post(shared: Shared): Promise<string> {
    const {at, note} = tracer("EnqueueNode.post");
    const state = needState(shared);
    const pending = state.pendingReview;
    assert(at("Check pending"), pending !== null, "No pending review");
    note({parent: pending.item.query});

    state.queue.push(...shared.nextQueries.map((q) => toQueueItem(q, pending)));
    markExplored(state, shared.nextQueries);
    state.pendingReview = null;
    await attempt(at("Save state"), () =>
      saveState(needBaseDir(shared), state),
    );

    return state.queue.length > 0 ? "continue" : "finish";
  }
}
```

Conventions: files `camelCase.ts` (nodes and classes `PascalCase.ts`), schemas and classes `PascalCase`, named exports only, no `any`, no `as`, no raw `try/catch`, JSON and API responses are `unknown` until parsed by a schema, and helpers sit below their callers.

## Testing Strategy

- Runner: `node:test` and `node:assert`, with tests compiled by tsc and run from `dist/`. Test files live in `test/`, mirroring `src/` (`test/flow`, `test/lib`, `test/lib/providers`, `test/node`, `test/struct`), with kebab-case names `*.test.ts`; `test/test-util.ts` holds shared stubs. `tsconfig.test.json` compiles `src` and `test` into `dist-test/`.
- **Unit (required):** `struct/*` schemas (valid, invalid, missing fields, failing path); review-file parsing (comments, blanks, empty); slug generation; word and token estimation; batching and the map-reduce loop (single call when it fits, batching when it does not, fail on no shrink, fail on oversized finding); Sources section rendering; prompt builders (first-query vs. with-parent variants, explored list included); LLM JSON response parsing; `EnqueueNode` (duplicates re-explored, `finish` on empty).
- **Integration (required):** the whole flow with `fetch` replaced by a stub and the review step fed by a scripted reader. Cover a 2-iteration run to a report, an empty list that keeps exploring queued queries, resume from a `state.json` fixture with and without `pendingReview`, resume of a `done` research (prints path, makes no API calls), and a report run with a tiny `LLM_CONTEXT_TOKENS` that forces map-reduce.
- **Not tested automatically:** live Brave and LLM calls (manual smoke test with real keys).
- No coverage threshold in V1. Every node's branch behavior and every `parse` must have at least one test.

## Boundaries

- **Always:** parse all external data (CLI, env, files, HTTP) into Zod structs before use; save state after each step marked "Save state"; use `unhappy` with trace context (`tracer`, `at`, `note`); run `pnpm build` and `pnpm test` before committing; write state atomically (temp file, then rename); keep API keys out of logs and state.
- **Ask first:** adding any dependency; changing the state JSON schema after V1 ships (bump `version`); changing the flow topology; editing `tsconfig.json` or `script/build.js`.
- **Never:** edit `src/lib/pocketflow.ts`; commit secrets or `data/`; use `any`/`as`/`.then()`/raw `try/catch`; swallow errors; dedupe user-provided queries; delete or skip failing tests without approval.

## Success Criteria

1. `new` with two topics enqueues both, explored = those two, and the first iteration prompt has no parent section.
2. A later prompt contains the parent query, parent summary, current query, the top `searchTopK` results and the full explored list.
3. After summarize, `state.json` contains `pendingReview`. After enqueue, the queue, explored set and findings are persisted and `pendingReview` is cleared.
4. The review file lists recommended queries as plain lines and explored queries as `#` comments. Edits, deletions and comments are honored after `done`.
5. A duplicate of an explored query that the user lists is explored again.
6. An empty next-queries list adds nothing and exploration continues with the queries still in the queue. The loop ends, and a report is produced, only when the queue is empty.
7. Killing the process at any point and running `resume <slug>` continues without repeating completed Brave/LLM calls, apart from the single in-flight step.
8. `report.md` is a single Markdown file built from all findings, with a prompt limit of `maxFinalReportWords` on the body, followed by a code-generated `## Sources` section listing every finding's result URLs.
   8a. When the estimated tokens of the combined summaries exceed the input budget, the report is produced through map-reduce and every LLM call stays within the budget. Otherwise exactly one LLM call is made.
9. Defaults: searchTopK 20, maxContextTokens 32768, maxSummaryWords 700, maxRecommendedQueries 5, maxFinalReportWords 4500 (tuned for a 1M-token model; see SPEC-tuned-defaults.md). Each is overridable by flag. Invalid values (non-positive integers) fail at startup with a clear error.
10. Missing env vars, a Brave or LLM HTTP error, or malformed LLM JSON fails loudly with a nested trace message. State on disk stays valid.
11. `pnpm build` and `pnpm test` pass.
12. Depth-first is the default: `[B]` + `[a1, a2]` gives `[a1, a2, B]`, and A -> [a1, a2], a1 -> [x], then B is explored as A, a1, x, a2, B. `new --breadth-first` gives A, B, a1, a2, x. `resume` keeps the saved order and rejects `--breadth-first`. State version 5 rejects older files.
13. Decomposition (see spec/archived/SPEC-decompose.md): a compound query is split, reviewed and never searched; sub-queries carry `rootQuery`, `decomposed`, `splitFrom`; atomic, `--no-decompose` and `decomposed` items make no decompose call; a crash after a split resumes at the sub-query review; the report is anchored to the original queries; no findings fails with "No findings to report"; version 5 rejects version 4.
14. The review prompt and `next-queries.conf` show the current query and its summary (at most 100 words), in separated sections, and the summary never leaks into the parsed queries.

## Out of Scope (Deferred)

- Parallel or concurrent query exploration: the flow is sequential, which keeps human review simple.
- Fetching and reading full page content: uses only the Brave LLM Context snippets.
- Other search providers or non-OpenAI LLM APIs: one provider each for V1.
- Auto-retry and backoff on API errors: V1 fails loudly and resume is the retry.
- Hard enforcement of word limits (truncation or re-prompt): V1 prompt-only.
- Depth limits (depth-first can run until `stop`/`end`) and token budgeting: V1 ends only when the queue is empty or the user interrupts with Ctrl-C.
- Inline citations (`[n]` markers tied to claims): V1 has only a per-query Sources section at the end.
- Accurate tokenization: V1 estimates from word count.
- Persisting map-reduce partials for resume: V1 re-runs the report step.
- Opening `$EDITOR`: the user edits the file elsewhere.
- `RESEARCH_DIR` or a configurable data root.

## Open Questions

None blocking. Decisions made after review:

- Source URLs are included, via a code-generated Sources section.
- Word limits are prompt-only.
- Resuming a finished research prints the report path and exits.
- Oversized reports use a word-count token estimate and map-reduce.
- The agent waits at the terminal for `done`; the user edits the file elsewhere.

Assumptions to confirm: `TOKENS_PER_WORD = 1.5` and `PROMPT_OVERHEAD_TOKENS = 1000` are fixed constants; the Sources section is not counted against `maxFinalReportWords`; `LLM_CONTEXT_TOKENS` is supplied by the user.
