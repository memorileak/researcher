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

- `src/index.ts`: entry point. `src/flow/research-flow.ts`: PocketFlow graph.
- `src/node/`: flow nodes (Init, Decompose, ReviewSubQueries, EnqueueSubQueries, Search, Summarize, ReviewQueries, Enqueue, Report).
- `src/struct/`: parsed data as Zod schemas with an inferred type of the same name (`Config`, `Env`, `Command`, `QueueItem`, `Finding`, `ResearchState`, ...), built only via `X.parse(raw)` (or `parseWith(at(...), X, raw)` from `src/lib/zod-parse.ts` for traced, readable errors); no zero values: absent is `null` (`pendingReview`, `pendingDecomposition`, and `Shared.state`/`env`/`current`; use `needState`/`needEnv`/`needCurrent`). Runtime classes (`Shared`, `ChatRequest`) keep `static new()` with zero-valued fields (never `undefined`; only `Shared.fetchFn`/`ask` are exceptions). Defaults and ranges live in the `Config` schema (`Config.parse({})` is the defaults); `USAGE` and `parseCommand(argv)` live in `Command.ts`.
- `src/lib/`: `llm.ts`, `brave.ts`, `prompt.ts`, `review.ts`, `store.ts`, `providers/` (protocols `openai-chat`, `openai-responses`, `anthropic`; presets in `registry.ts`).
- `src/lib/pocketflow.ts`: vendored. **Do not edit.**
- File names: kebab-case in `src/flow/`, `src/lib/` and `test/`; PascalCase in `src/struct/` and `src/node/`.
- `test/`: all tests (`*.test.ts`, kebab-case), mirroring the `src/` folders, plus `test/test-util.ts` (shared test stubs). No tests under `src/`.
- Docs: `README.md` (usage), `SPEC.md` (main spec) plus `SPEC-*.md` deltas while in progress; `spec/archived/` and `tasks/archived/` hold finished deltas, plans and todos.

## Configuration

- Provider settings come from env only and are never stored in state: required `BRAVE_API_KEY`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_CONTEXT_TOKENS`; optional `LLM_PROVIDER` (`openai` default, `openrouter`, `anthropic`, `ghcp`), `LLM_API_STYLE`, `LLM_BASE_URL`, `LLM_MAX_OUTPUT_TOKENS`, `LLM_EXTRA_HEADERS`.
- Defaults are tuned for a 1M-context model: `searchTopK` 20, `maxContextTokens` 32768, `maxSummaryWords` 700, `maxRecommendedQueries` 5, `maxFinalReportWords` 4500, `maxBackgroundWords` 200, `maxSubQueries` 10, `enrich` on, `decompose` on, `breadthFirst` off (depth-first; set per run with `new --breadth-first`, not an env var). Startup fails if the model context is too small (34,818 tokens needed with defaults). When changing a default, update `Config.ts`, `USAGE`, `README.md`, `SPEC.md` and tests together.

## Commands

- `pnpm build`, `pnpm test` (builds, runs `script/chkassrt.js`, then `node --test "dist-test/**/*.test.js"`; `tsconfig.test.json` compiles `src` and `test` into `dist-test/`).
- `pnpm lint:assert` lists `assert(...)` calls in `src/` with compound (`&&`/`||`) conditions; exits 1 if any. Move such a condition into a named function (shared guards live in `src/lib/parse.ts`).
- `pnpm install` needs `--store-dir /home/tung/.local/share/pnpm/store --config.package-import-method=copy`.
- Run: `node dist/index.js new --query "..."` or `node dist/index.js resume <slug>`.

## Workflow

- Follow the gated spec-driven flow: spec, then plan and tasks (`tasks/plan.md`, `tasks/todo.md`), then implementation, with a human checkpoint after each phase. Keep `pnpm test` green at each step. When done, fold the delta into `SPEC.md`, mark it `Status: implemented`, and move it to `spec/archived/`; check off the todo and move plan and todo to `tasks/archived/<name>-plan.md` and `<name>-todo.md`.
- Known limits: Brave 429s are not retried; there is no search fallback.

<!-- PROJECT_END -->

<!-- DEFENSIVE_PROGRAMMING_START -->

# Defensive programming with unhappy

Fail loudly and early, with enough context to diagnose. Use the utilities from `unhappy`.

## Rules

1. **Use `unhappy` utilities for all error handling.** Never use raw `try/catch`.
2. **Wrap every fallible call** in `attempt`/`attemptSync` or `tryCatch`/`tryCatchSync`. Never swallow an error silently: either propagate it with a trace, or handle it explicitly (e.g. log it and continue).
3. **Trace on the way out.** Always throw `errWithTrace(trace, originalError)`. Never throw an error without a trace.
4. **Build the `diag` object as you go.** Record values into it (with `note`) as they become known.
5. **`assert` assumptions and invariants** with a trace entry. It throws and narrows types. Keep the condition simple: see the `assert` condition rule in "Linear, readable code".
6. **Parse at boundaries once.** Data at a boundary is `unknown` until parsed into a trusted type. Trusted data after parsing can be passed around without re-validation. Boundary examples: CLI args, env vars, files, user inputs, raw database records, external API results, etc.
7. **No `any`.** Use `unknown` plus parsing.

## Parsing untrusted data at boundaries

1. **Use Zod for defining data struct schemas, validating and parsing raw unknown data into trusted data types:** This project comes with Zod v4 installed, use it.

2. **Never return untrusted data.** If a function receives untrusted data, it must parse it into a trusted type before returning.

## Traceable coding pattern

1. **Start a function with `tracer`**: `tracer(func, diag)` takes the function name and the initial diagnostics (usually the function parameters). It returns `at`, which produces a `TraceEntry` from a step name, and `note`, which adds values to the diagnostics. `at` captures the diagnostics as they are when it is called, so values passed to `note` afterwards are not included in earlier entries.

```ts
import {
  attempt,
  attemptSync,
  assert,
  errWithTrace,
  tracer,
  tryCatch,
} from "unhappy";

function myFunction(param1: string, param2: number): void {
  const {at, note} = tracer("myFunction", {param1, param2});
  // Function body here
}
```

2. **Wrap every fallible call** in `attempt`/`attemptSync` or `tryCatch`/`tryCatchSync`. When throwing, always include a trace entry.

```ts
// attempt/attemptSync are shortcuts: they throw on error with a trace entry.
// Keep the callback a one-expression call to a named function.
const data = await attempt(at("Fallible action"), () => fallibleCall());

// tryCatch/tryCatchSync if you want to handle the TryCatchResult yourself
const rs = await tryCatch(() => fallibleCall());
if (rs.error) {
  throw errWithTrace(at("Fallible action"), rs.error);
}

// Raise a new error (not caused by another call)
throw errWithTrace(at("Check cart state"), new Error("Cart is locked"));
```

`errWithTrace` mutates the error and appends to `error.traces`. Do not call it on an error that `attempt`/`attemptSync`/`unwrap` already traced in the same function; that adds a duplicate entry. `errmsg(error)` prints the traces outermost first.

3. **Build `diag` as you go**: record values with `note` as they become known. For arrays, record the length. For objects, record the id or other identifying fields.

```ts
note({url});
const items = await attempt(at("Get items from URL"), () => getItems(url));
note({items: items.length});
```

4. **`assert` assumptions and invariants** with a trace entry. It throws and narrows types.

```ts
const rawItems: unknown = await attempt(
  at("Fetch raw items from URL"),
  () => fetchJson(url), // fetchJson: your helper returning parsed JSON as `unknown`
);
assert(
  at("Validate rawItems"),
  isNonEmptyArray(rawItems),
  "Expected non-empty array of rawItems",
);
note({rawItems: rawItems.length});
return rawItems.map((raw, i) =>
  attemptSync(at(`Parse rawItems[${i}]`), () => Item.parse(raw)),
);

// A compound condition (&&, ||) is split into a function named by intent.
function isNonEmptyArray(v: unknown): v is unknown[] {
  return Array.isArray(v) && v.length > 0;
}
```

Note: `tracer` never mutates a diagnostics object after creating it, so `at` is cheap and entries can share it. The copy happens in `note`. Nested objects are not copied, so do not mutate them after recording them.

Simple helpers and tests do not need `tracer`. Use it where a failure needs diagnosing.

## Checklist

- [ ] Every fallible call is in `attempt`/`attemptSync` or `tryCatch`/`tryCatchSync`.
- [ ] Every throw uses `errWithTrace(trace, originalError)`.
- [ ] Invariants use `assert` with trace context.
- [ ] External data is `unknown` until parsed by Zod.
- [ ] Each data struct schema is defined with Zod.
- [ ] No `any`, no silently swallowed errors.

<!-- DEFENSIVE_PROGRAMMING_END -->

<!-- LINEAR_CODE_FLOW_START -->

# Linear, readable code

Rules for code that reads top to bottom with minimal branching and nesting, using `unhappy`.

## Rules

1. **Guard clauses first.** Check invalid input or state at the top (`assert`, or an early `return`/`continue`/`throw`), then write the happy path unindented. Never wrap the main logic in `if (ok) { ... }`.
2. **Max 2 nesting levels** of `if`/`else`/`for`/`while`/`switch`. Deeper? Extract a function or invert with a guard.
3. **No `else` after `return`/`throw`/`continue`.** Prefer early exits over `else` chains.
4. **`async`/`await` only.** No `.then()` chains, no callback-style APIs (wrap them in a Promise once, at the edge).
5. **No inline anonymous callbacks** beyond trivial one-expression lambdas (`x => x.id`). Anything with statements gets a named function. This includes callbacks passed to `attempt`/`tryCatch`: use `() => namedFn(args)`.
6. **No raw `try/catch`.** Use `attempt`/`attemptSync` to add trace and propagate. Use `tryCatch`/`tryCatchSync` and check `error` when you must handle failure locally.
7. **One function, one job**, at one level of abstraction. A function that mixes orchestration and detail, or needs "and" to describe it, gets split.
8. **Name the intent.** Extract complex conditions into named booleans or functions (`const isExpired = ...`). Avoid more than 3 parameters; pass a typed object instead.
   - **`assert(...)` conditions:** a trivial atomic condition may be inline (`x !== null`, `n > 0`, `isFoo(x)`). A compound condition (`&&`, `||`) is split into a function (a type guard when it narrows) or a named boolean, named by intent, and `assert` receives that name.
9. **Step-down order.** Entry/orchestration functions at the top of the file. Helpers go below, in the order they are first called.
10. **Prefer `function x() {...}` over `const x = () => { ... }`**. This supports the step-down order above, because function declarations are hoisted.
11. **Prefer data flow over mutation.** Use `map`/`filter` with named functions, or a flat loop, over loops that mutate several outer variables.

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
async function processOrder(order: Order | undefined): Promise<void> {
  if (!order) {
    return;
  }

  for (const item of order.items.filter(isInStock)) {
    await shipOrLog(item);
  }
}

function isInStock(item: Item): boolean {
  return item.stock > 0;
}

async function shipOrLog(item: Item): Promise<void> {
  const {at} = tracer("shipOrLog", {item: item.id});
  const {error} = await tryCatch(() => ship(item));
  if (error) {
    // Handled explicitly: log and continue with the next item.
    console.error(errmsg(errWithTrace(at("Ship item"), error)));
  }
}
```

## Checklist

- [ ] Invalid cases exit early; the happy path is unindented.
- [ ] Nesting depth is at most 2; no `else` after an early exit.
- [ ] No `.then()` or callback APIs; `async`/`await` only.
- [ ] No inline callbacks with statements; they are named functions.
- [ ] No raw `try/catch`; use `attempt`/`attemptSync` or `tryCatch`/`tryCatchSync`.
- [ ] Each function does one thing at one abstraction level.
- [ ] Complex conditions are named; functions take at most 3 params.
- [ ] No `assert(...)` has a compound (`&&`, `||`) condition inline; it is split into a function named by intent.
- [ ] Callers sit above the helpers they call.
- [ ] No top-level `const x = () => { ... }`; use `function x() { ... }`.
- [ ] Data flows through `map`/`filter` or a flat loop rather than mutating several outer variables.

<!-- LINEAR_CODE_FLOW_END -->
