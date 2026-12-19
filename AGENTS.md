<!-- DEFENSIVE_PROGRAMMING_START -->

# Defensive programming with unhappy

Fail loudly, early, with enough context to diagnose. Uses `attempt`, `attemptSync`, `assert`, `str`, `errmsg`, `errstr`, `Trace` from `unhappy`.

## Rules

1. **Use `unhappy` for all error handling.** No ad-hoc `try/catch` or messages.
2. **Parse at boundaries, once.** Boundaries: CLI args, env vars, files, tool args, external API results. Raw input is `unknown` until parsed into a trusted type. Code past the boundary takes trusted types and never re-validates.
3. **Every data structure is a class** with public fields, a static `new()` (empty instance, every field present and explicitly `undefined`), and a static `parse(raw: unknown)` (fills fields, validates, throws with trace context).
4. **Wrap every fallible call** in `attempt` (async) or `attemptSync` (sync) with a trace context message. Never swallow errors.
5. **`assert` assumptions and invariants** with trace context. It throws and narrows types.
6. **Build context** with a local `fmsg` + `trc = Trace.new()` (below). Push values as they become known. Format values with `str()`, never raw interpolation.
7. **No `any`, no `as`.** Use `unknown` plus parsing.

## fmsg + Trace

`fmsg` prefixes the function name and joins parts with `; `. `Trace` accumulates `key=value` pairs and stringifies. `attempt` prepends its context to the underlying error, so errors nest as they propagate: `[main] Get items; url=... : [getItems] Fetch; url=... : HTTP 500`. At the top level catch once; print with `errmsg` (one line, user-facing) or `errstr` (stacks and causes, logs).

## Example

```ts
import {assert, attempt, attemptSync, str, Trace} from "unhappy";

class Item {
  id: string | undefined;
  quantity: number | undefined;

  static new(): Item {
    const o = new Item();
    o.id = undefined;
    o.quantity = undefined;
    return o;
  }

  static parse(raw: unknown): Item {
    const fmsg = (...m: (string | Trace)[]) => `[Item.parse] ${m.join("; ")}`;
    const trc = Trace.new();
    trc.push("raw", raw);

    assert(typeof raw === "object" && raw !== null, fmsg("Not an object", trc));
    const id: unknown = "id" in raw ? raw.id : undefined;
    const quantity: unknown = "quantity" in raw ? raw.quantity : undefined;
    trc.pushEntries({id, quantity});

    assert(typeof id === "string" && id.trim() !== "", fmsg("Invalid id", trc));
    assert(Number.isInteger(quantity), fmsg("Invalid quantity", trc));

    const o = Item.new();
    o.id = id;
    o.quantity = quantity as number;
    return o;
  }
}

async function getItems(url: string): Promise<Item[]> {
  const fmsg = (...m: (string | Trace)[]) => `[getItems] ${m.join("; ")}`;
  const trc = Trace.new();
  trc.push("url", url);

  const raw = await attempt<unknown>(fmsg("Fetch", trc), async () => {
    const res = await fetch(url);
    assert(res.ok, fmsg(`HTTP ${str(res.status)}`));
    return res.json();
  });
  assert(Array.isArray(raw) && raw.length > 0, fmsg("No items", trc));

  return raw.map((x: unknown, i: number) =>
    attemptSync(fmsg(`Parse items[${i}]`, trc), () => Item.parse(x)),
  );
}
```

Entry points validate their own inputs (args, env) with `assert`, wrap each step in `attempt`, and pass only trusted values onward.

## Checklist

- [ ] External data is `unknown` until parsed by a class's `parse`.
- [ ] Each class has `new()` (all fields set) and `parse(raw: unknown)`.
- [ ] Every fallible call is in `attempt`/`attemptSync` with `fmsg(..., trc)` context.
- [ ] Invariants use `assert` with trace context.
- [ ] Values in messages go through `str()` or `Trace`.
- [ ] No `any`, no `as`, no silent `catch`.

<!-- DEFENSIVE_PROGRAMMING_END -->

<!-- MAXIMIZE_LINEARITY_START -->

# Linear, readable code

Rules for code that reads top to bottom with minimal branching and nesting, using `unhappy`. Pairs with Defensive Programming above.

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

After:

```ts
import {assert, attempt, str, Trace} from "unhappy";

async function processOrder(order: Order): Promise<void> {
  const fmsg = (...m: (string | Trace)[]) => `[processOrder] ${m.join("; ")}`;
  assert(order.items.length > 0, fmsg("Empty order"));

  for (const item of order.items.filter(isInStock)) {
    await attempt(fmsg("Ship item", `id=${str(item.id)}`), () => ship(item));
  }
}

function isInStock(item: Item): boolean {
  return item.stock > 0;
}
```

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
