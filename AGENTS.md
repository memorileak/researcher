<!-- PROJECT_START -->

# Project: Researcher

A TypeScript CLI agent that does iterative web research with a human in the loop. Given a query, it searches Brave, has an LLM summarize the results and recommend follow-up queries, lets the user edit those queries, and repeats until the queue is empty. It then writes a final report with a code-built Sources section.

## How it works

1. `new --query "..." [--slug s]` starts a run. `resume <slug>` continues one.
2. Per query: an LLM decompose step first splits a compound query into sub-queries (reviewed by the user, never searched itself); then Brave LLM Context search (`/res/v1/llm/context`), then an LLM summary, optional model-knowledge background (kept separate and labelled "not sourced"), and recommended sub-queries.
3. Order: depth-first by default (new queries go to the front of the queue); `new --breadth-first` makes it FIFO. The order is saved in the config and fixed for the run.
4. Review step: the user sees the current query and its summary (first 100 words), edits `data/<slug>/next-queries.conf` (`#` lines are comments), then answers `done` (use the file), `stop` (add no queries from this one; the queue is still explored) or `end` (drop the queue and write the report now). Input is case-insensitive.
5. State is saved to `data/<slug>/state.json` after each step, so any run can resume after a crash. State version is 5; older files are rejected, not migrated.
6. The report uses map-reduce when findings exceed the context budget.

## Layout

- `src/index.ts`: entry point. `src/flow/researchFlow.ts`: PocketFlow graph.
- `src/node/`: flow nodes (Init, Decompose, ReviewSubQueries, EnqueueSubQueries, Search, Summarize, ReviewQueries, Enqueue, Report). `src/node/testUtil.ts`: shared test stubs.
- `src/struct/`: data classes (`Config`, `Env`, `Command`, `ResearchState`, `Shared`, ...). Fields are zero-valued in the constructor (never `undefined`; only `Shared.fetchFn`/`ask` are exceptions); use `isPending()` for pending review/decomposition, `0` for unset numbers. Defaults and ranges live in `Config.ts` (`Config.new()` is all zeros, `Config.defaults()` has the real defaults); `USAGE` lives in `Command.ts`.
- `src/lib/`: `llm.ts`, `brave.ts`, `prompt.ts`, `review.ts`, `store.ts`, `providers/` (protocols `openaiChat`, `openaiResponses`, `anthropic`; presets in `registry.ts`).
- `src/lib/pocketflow.ts`: vendored. **Do not edit.**
- Docs: `README.md` (usage), `SPEC.md` (main spec) plus `SPEC-*.md` deltas while in progress; `spec/archived/` and `tasks/archived/` hold finished deltas, plans and todos.

## Configuration

- Provider settings come from env only and are never stored in state: required `BRAVE_API_KEY`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_CONTEXT_TOKENS`; optional `LLM_PROVIDER` (`openai` default, `openrouter`, `anthropic`, `ghcp`), `LLM_API_STYLE`, `LLM_BASE_URL`, `LLM_MAX_OUTPUT_TOKENS`, `LLM_EXTRA_HEADERS`.
- Defaults are tuned for a 1M-context model: `searchTopK` 20, `maxContextTokens` 32768, `maxSummaryWords` 700, `maxRecommendedQueries` 5, `maxFinalReportWords` 4500, `maxBackgroundWords` 200, `maxSubQueries` 10, `enrich` on, `decompose` on, `breadthFirst` off (depth-first; set per run with `new --breadth-first`, not an env var). Startup fails if the model context is too small (34,818 tokens needed with defaults). When changing a default, update `Config.ts`, `USAGE`, `README.md`, `SPEC.md` and tests together.

## Commands

- `pnpm build`, `pnpm test` (builds, then `node --test dist/**/*.test.js`).
- `pnpm install` needs `--store-dir /home/tung/.local/share/pnpm/store --config.package-import-method=copy`.
- Run: `node dist/index.js new --query "..."` or `node dist/index.js resume <slug>`.

## Workflow

- Follow the gated spec-driven flow: spec, then plan and tasks (`tasks/plan.md`, `tasks/todo.md`), then implementation, with a human checkpoint after each phase. Keep `pnpm test` green at each step. When done, fold the delta into `SPEC.md`, mark it `Status: implemented`, and move it to `spec/archived/`; check off the todo and move plan and todo to `tasks/archived/<name>-plan.md` and `<name>-todo.md`.
- Known limits: Brave 429s are not retried; there is no search fallback.

<!-- PROJECT_END -->

<!-- DEFENSIVE_PROGRAMMING_START -->

# Defensive programming with unhappy

Fail loudly, early, with enough context to diagnose. Uses `attempt`, `attemptSync`, `assert`, `str`, `errmsg`, `errstr`, `Trace` from `unhappy`.

## Rules

1. **Use `unhappy` for all error handling.** No ad-hoc `try/catch` or messages.
2. **Parse at boundaries, once.** Boundaries: CLI args, env vars, files, tool args, external API results. Raw input is `unknown` until parsed into a trusted type. Code past the boundary takes trusted types and never re-validates.
3. **Every data structure is a class** with public fields, a static `new()` (default instance with every field initialized to its type's empty/zero value, e.g., `""`, `0`, `false`, `[]`, `{}`), and a static `parse(raw: unknown)` (fills fields, validates, throws with trace context).
4. **Wrap every fallible call** in `attempt` (async) or `attemptSync` (sync) with a trace context message. Never swallow errors.
5. **`assert` assumptions and invariants** with trace context. It throws and narrows types.
6. **Build context** with a local `fmsg` + `trc = Trace.new()` (below). Push values as they become known. Format values with `str()`, never raw interpolation.
7. **No `any`, no `as`.** Use `unknown` plus parsing.

## fmsg + Trace

`fmsg` prefixes the function name and joins parts with `; `. Keep the prefix equal to the function name (update it on rename). `Trace` accumulates `key=value` pairs and stringifies. `attempt` prepends its context to the underlying error, so errors nest as they propagate: `[main] Get items; url=... : [getItems] Fetch; url=... : HTTP 500`. At the top level catch once; print with `errmsg` (one line, user-facing) or `errstr` (stacks and causes, logs).

## Example

```ts
import {
  assert,
  attempt,
  attemptSync,
  errmsg,
  str,
  tryCatch,
  Trace,
} from "unhappy";

class Item {
  id: string;
  quantity: number;

  constructor() {
    this.id = "";
    this.quantity = 0;
  }

  static new(): Item {
    return new Item();
  }

  static parse(raw: unknown): Item {
    const fmsg = (...m: (string | Trace)[]) => `[Item.parse] ${m.join("; ")}`;
    const trc = Trace.new();

    assert(typeof raw === "object" && raw !== null, fmsg("Not an object", trc));
    const id: unknown = "id" in raw ? raw.id : undefined;
    const quantity: unknown = "quantity" in raw ? raw.quantity : undefined;
    trc.pushEntries({id, quantity});

    assert(typeof id === "string" && id.trim() !== "", fmsg("Invalid id", trc));
    assert(
      typeof quantity === "number" && Number.isInteger(quantity),
      fmsg("Invalid quantity", trc),
    );

    const o = Item.new();
    o.id = id;
    o.quantity = quantity;
    return o;
  }
}

async function main(url: string): Promise<void> {
  const fmsg = (...m: (string | Trace)[]) => `[main] ${m.join("; ")}`;
  const trc = Trace.new();
  trc.push("url", url);

  assert(
    typeof url === "string" && url.trim() !== "",
    fmsg("Invalid url", trc),
  );

  const items = await attempt(fmsg("Get items", trc), () => getItems(url));
  console.log(`${items.length} items`);
}

async function getItems(url: string): Promise<Item[]> {
  const fmsg = (...m: (string | Trace)[]) => `[getItems] ${m.join("; ")}`;
  const trc = Trace.new();
  trc.push("url", url);

  const raw = await attempt(fmsg("Fetch", trc), () => fetchJson(url));
  assert(Array.isArray(raw) && raw.length > 0, fmsg("No items", trc));
  trc.push("raw.length", raw.length);

  const rows: unknown[] = raw;
  const items: Item[] = [];
  for (const [i, row] of rows.entries()) {
    items.push(
      attemptSync(fmsg(`Parse items[${i}]`, trc), () => Item.parse(row)),
    );
  }
  return items;
}

async function fetchJson(url: string): Promise<unknown> {
  const fmsg = (...m: (string | Trace)[]) => `[fetchJson] ${m.join("; ")}`;
  const res = await fetch(url);
  assert(res.ok, fmsg(`HTTP ${str(res.status)}`));
  return res.json();
}

async function run(): Promise<void> {
  const rs = await tryCatch(() => main(process.argv[2] ?? ""));
  if (rs.error) {
    console.error(errmsg(rs.error));
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  await run();
}
```

Entry points validate their own inputs (args, env) with `assert`, wrap each step in `attempt`, and pass only trusted values onward.

## Checklist

- [ ] External data is `unknown` until parsed by a class's `parse`.
- [ ] Each class has `new()` (all fields set to empty/zero) and `parse(raw: unknown)`.
- [ ] Every fallible call is in `attempt`/`attemptSync` with `fmsg(..., trc)` context.
- [ ] Invariants use `assert` with trace context.
- [ ] Values in messages go through `str()` or `Trace`.
- [ ] No `any`, no `as`, no silent `catch`.

<!-- DEFENSIVE_PROGRAMMING_END -->

<!-- MAXIMIZE_LINEARITY_START -->

# Linear, readable code

Rules for code that reads top to bottom with minimal branching and nesting, using `unhappy`.

## Rules

1. **Guard clauses first.** Check invalid input or state at the top (`assert`, or an early `return`/`continue`/`throw`), then write the happy path unindented. Never wrap the main logic in `if (ok) { ... }`.
2. **Max 2 nesting levels** of `if`/`else`/`for`/`while`/`switch`. Deeper? Extract a function or invert with a guard.
3. **No `else` after `return`/`throw`/`continue`.** Prefer early exits over `else` chains.
4. **`async`/`await` only.** No `.then()` chains, no callback-style APIs (wrap them in a Promise once, at the edge).
5. **No inline anonymous callbacks** beyond trivial one-expression lambdas (`x => x.id`). Anything with statements gets a named function.
6. **No raw `try/catch`.** Use `attempt`/`attemptSync` to add context and propagate. Use `tryCatch`/`tryCatchSync` and check `error` when you must handle failure locally. Use `unwrapOr` to recover with a fallback.
7. **One function, one job**, at one level of abstraction. A function that mixes orchestration and detail, or needs "and" to describe it, gets split.
8. **Name the intent.** Extract complex conditions into named booleans or functions (`const isExpired = ...`). Avoid more than 3 parameters; pass a typed object instead.
9. **Step-down order.** Entry/orchestration functions at the top of the file. Helpers go below, in the order they are first called.
10. **Prefer data flow over mutation.** Use `map`/`filter` with named functions, or a flat loop, over loops that mutate several outer variables.

## Example

Before:

```ts
async function processOrder(order: Order | undefined) {
  if (order) {
    if (order.items.length > 0) {
      for (const item of order.items) {
        if (item.stock > 0) {
          try {
            await ship(item);
          } catch (e) {
            console.log(e);
          }
        }
      }
    }
  }
}
```

After (same behavior: tolerates a missing order, ignores an empty order, logs a failed shipment and continues):

```ts
import {errmsg, str, tryCatch} from "unhappy";

async function processOrder(order: Order | undefined): Promise<void> {
  if (!order) return;

  for (const item of order.items.filter(isInStock)) {
    await shipOrLog(item);
  }
}

function isInStock(item: Item): boolean {
  return item.stock > 0;
}

async function shipOrLog(item: Item): Promise<void> {
  const {error} = await tryCatch(() => ship(item));
  if (error) {
    console.log(`[shipOrLog] Ship item; id=${str(item.id)}: ${errmsg(error)}`);
  }
}
```

Refactoring for linearity must not change behavior. If you want a failed shipment to abort the loop instead, that is a behavior change: use `await attempt(fmsg("Ship item", ...), () => ship(item))` and say so explicitly.

## Checklist

- [ ] Invalid cases exit early; the happy path is unindented.
- [ ] Nesting depth is at most 2; no `else` after an early exit.
- [ ] No `.then()` or callback APIs; `async`/`await` only.
- [ ] No inline callbacks with statements; they are named functions.
- [ ] No raw `try/catch`; uses `attempt`, `tryCatch`, or `unwrapOr`.
- [ ] Each function does one thing at one abstraction level.
- [ ] Complex conditions are named; functions take at most 3 params.
- [ ] Callers sit above the helpers they call.

<!-- MAXIMIZE_LINEARITY_END -->
