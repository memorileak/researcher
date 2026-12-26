# Implementation Plan: `unhappy` v2 and Zod struct migrations

Source spec: none yet. This is a refactor with no user-visible change; `SPEC.md` §"Structures" (line ~57, the class/zero-value rule) must be updated when Phase 2 lands. Tasks are tracked in `tasks/todo.md` (no external tracker designated).

## Overview

Two sequential migrations, behaviour-preserving (CLI, `state.json` format at version 5, prompts, report output unchanged):

1. **`unhappy` 1.x to `unhappy-v2`** (import name `unhappy-v2`, already in `package.json` next to `unhappy`). v2 breaks the API: string contexts and `Trace`/`str`/`errstr` are gone. Traces are now `TraceEntry` objects built by `tracer(func, diag)` (`at`, `note`); `attempt(at("step"), f)`, `assert(at("step"), cond, msg)`, `unwrap(at("step"), rs)`; the original error is rethrown with `error.traces` instead of being wrapped. `unwrapOr`/`aggregate` removed. Fallout from this: `fmsg`/`trc` pairs everywhere become `tracer`/`at`/`note`.
2. **Class structs to Zod schemas.** Replace the hand-written `class X { constructor; static new; static parse }` with `z.object` schemas plus `z.infer` types, so the schema is the single source of truth for validation, defaults and types.

## Findings from reading the code

- 34 files import `unhappy` (src, tests, and `script/build.js`, which also uses removed `errstr`/`str`). ~116 `assert`, ~30 `attempt`, 12 `attemptSync`, 3 `tryCatch`, 1 `errmsg`. All use the v1 `fmsg` + `Trace.new()` idiom.
- `unhappy` (v1) and `unhappy-v2` are both installed, under different import names, so they can **coexist**. This lets us migrate module by module with the build green throughout. Errors thrown by v1 code are plain `Error`s to v2 callers, so mixing is safe.
- Structs (11 files in `src/struct/`): `Config`, `Env`, `Command`, `QueueItem`, `SearchResult`, `Finding`, `Decomposition`, `PendingReview`, `PendingDecomposition`, `ResearchState`, `Shared`. Hand-rolled helpers in `src/lib/parse.ts` (`asRecord`, `isNonEmptyString`, `isPositiveInt`, `isStringArray`) exist only to serve them. Also used by `lib/*` (e.g. `review.ts`, `brave.ts`, provider code); check with grep during Phase 2.
- Non-trivial struct behaviour that Zod must reproduce:
  - `Config.parse`: per-field defaults, positive-int check, ranges (`searchTopK` 1-50, `maxContextTokens` 1024-32768), booleans default true/false; `Config.defaults()` = `parse({})`.
  - `Env.parse`: reads `process.env`-shaped records (`BRAVE_API_KEY` etc.), provider presets, API style per provider, `LLM_EXTRA_HEADERS` JSON, context-size fit check.
  - `Decomposition.parse`: cross-field rules (atomic implies empty; not atomic implies non-empty) and normalisation (a single sub-query becomes atomic; trim).
  - `ResearchState`: `version === 5` guard with a friendly message; `explored` is a `Set` in memory but an array in JSON; `pendingReview`/`pendingDecomposition` are `null` in JSON when not pending but always present in memory; mutual exclusion check; `config.breadthFirst` must be present on disk.
  - `Command.parse`: `node:util` `parseArgs` plus cross-flag rules; not a plain data schema.
  - `Shared`: holds functions (`fetchFn`, `ask`) and runtime state; not parsed from anything.
- `SPEC.md` mandates zero-valued structs (`X.new()`, never `undefined`, `isPending()` method). The rule is narrowed to runtime objects only (`Shared`, `ChatRequest`); see decisions 5, 6 and 8.
- Direct (non-parse) `X.new()` uses today: `PendingReview.new`/`PendingDecomposition.new` (4 node sites), `Shared.new` (`index.ts`), `ChatRequest.new` (`llm.ts`), ~23 in tests. `explored.add` appears at 2 sites.

## Architecture Decisions

1. **Unhappy first, structs second.** The unhappy migration is mechanical and touches everything; doing it first means all new Zod code is written in v2 style once, with no throwaway v1 code.
2. **Coexistence, then removal and rename.** Migrate imports file by file from `"unhappy"` to `"unhappy-v2"`. Struct files stay on v1 during Phase 1 (Phase 2 rewrites them anyway). In the last task, once `grep -r 'from "unhappy"' src script` is empty, remove the v1 dependency, point the name `unhappy` at the v2 tarball and rename all `"unhappy-v2"` imports back to `"unhappy"`.
3. **Tracer convention.** Each fallible function starts with `const {at, note} = tracer("fnName", {params})`; `note` values as they become known (array lengths, ids). Callbacks to `attempt` stay one-expression calls to named functions. No `fmsg`/`Trace`. Follows AGENTS.md rules (named helpers, no raw try/catch, `errWithTrace` for new errors, no double tracing).
4. **Zod pattern.** In each struct file: `export const X = z.object({...}).strict()-or-default` and `export type X = z.infer<typeof X>`. The same name for value and type keeps `X.parse(raw)` call sites working. Parse failures go through `attemptSync(at("Parse X"), () => X.parse(raw))` at boundaries; Zod error text is formatted with `z.prettifyError` where a readable message is needed. Test assertions on old error messages are updated to the new messages.
5. **Zod only for parsed data; runtime objects stay classes.** Parsed data structs (`SearchResult`, `QueueItem`, `Decomposition`, `Finding`, `PendingReview`, `PendingDecomposition`, `Config`, `Env`, `Command`, `ResearchState`) become Zod schema + `z.infer` type with the same exported name, and no `new()`/zero-value constructors (`X.parse(raw)` is the only way in). Runtime objects (`Shared`, `ChatRequest`) keep their class with `static new()`.
6. **No zero values in Zod structs.** "Absent" is `null`: `pendingReview`/`pendingDecomposition` are `PendingReview | null` (matching `state.json`, so bytes stay identical); `isPending()` is replaced by `!== null`. `explored` is a `string[]` in memory and on disk (was `Set`); the two `.add` sites use an `includes` check. `ResearchState.start(...)` becomes `startState(slug, queries, config)`. Consumers that built structs field-by-field (`SummarizeNode`, `DecomposeNode`, `InitNode`) build plain object literals typed by the inferred type. `state.json` format and version 5 are unchanged, so no codec is needed.
7. **Vertical slices in Phase 2.** Each task migrates one struct together with its parse sites, its consumers, and its tests, so the build and tests stay green. Leaf structs first, `ResearchState` last.
8. **`Command`** becomes a Zod schema for the result plus a `Command.parse`-style function `parseCommand(argv)` holding the `parseArgs` logic. **`Shared`** stays a class with `static new()`, but its fields of Zod types (`state`, `env`, `current`) become `| null` and are asserted non-null at the point of use (the existing "zero value must never reach use" rule); `fetchFn`/`ask` stay `| undefined`; `results`, `nextQueries`, `baseDir`, `reviewCommand` keep their zero values. `ChatRequest` stays a class.

## Dependency graph

```
Phase 1 (unhappy v2)                       Phase 2 (Zod)
build script (T1)                          SearchResult, QueueItem, Decomposition (T6)
  └─ lib leaf: parse.ts, store, tokens,      └─ Finding, PendingReview, PendingDecomposition (T7)
     http, brave, llm, providers (T2,T3)           ├─ Config (+Command overrides) (T8)
       └─ nodes + flow + index (T4)                 ├─ Env (T9)
            └─ tests (T5)                           └─ ResearchState + store (T10)
                                                          └─ Command, Shared (T11)
                                                                └─ cleanup, docs, drop v1 (T12)
```

Phase 2 depends on Phase 1 only for style (not technically); T6 onward depend on T6.

## Task List

See `tasks/todo.md` for the full tasks with acceptance criteria. Order:

### Phase 1: `unhappy` v2

- [x] T1: Migrate `script/build.js` (also validates the v2 pattern on a small file)
- [x] T2: Migrate `src/lib` core (store, parse-free helpers: tokens, mapReduce, sources, runReview, review)
- [x] T3: Migrate LLM and Brave layer (`llm`, `brave`, `prompt`, `providers/*`)
- [x] T4: Migrate nodes, flow and `index.ts`
- [x] T5: Migrate the test files to v2 (error-message and trace assertions)

### Checkpoint: Phase 1

### Phase 2: Zod structs

- [x] T6: Leaf structs: `SearchResult`, `QueueItem`, `Decomposition`
- [x] T7: `Finding`, `PendingReview`, `PendingDecomposition`
- [x] T8: `Config` (schema defaults/ranges) and Command overrides
- [x] T9: `Env`
- [x] T10: `ResearchState` and `store`
- [x] T11: `Command` and `Shared` (class kept; fields nulled)
- [x] T12: Cleanup: delete `lib/parse.ts` helpers, drop `unhappy` v1, update `SPEC.md`, `README.md`, `AGENTS.md`

### Checkpoint: Complete

## Risks and Mitigations

| Risk                                                                                                                | Impact                     | Mitigation                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v2 rethrows the original error instead of wrapping it; tests asserting wrapped messages (`/\[fn\] ...; .../`) break | Med                        | T5 rewrites those to assert on message plus `error.traces` (func/step); done early in the phase                                                             |
| `errmsg` output format differs; CLI error text changes                                                              | Low                        | One call site (`index.ts`); smoke-test a bad command                                                                                                        |
| Zod error messages replace hand-written ones                                                                        | Med                        | Accept, update tests; use `z.prettifyError`; keep friendly custom messages for the old-version state file and key cross-field rules via `.refine`/`message` |
| `state.json` shape drift breaks resume of existing runs                                                             | High                       | Fixture test of a pre-migration v5 file in T10; byte-compare save output before/after                                                                       |
| Null-vs-empty pending mapping done wrong                                                                            | Med                        | Round-trip and fixture tests (T10)                                                                                                                          |
| `Shared` fields typed `                                                                                             | null` let a null reach use | Med                                                                                                                                                         | `assert` non-null at each node's `prep`; covered by node tests |
| `explored` Set to array changes dedup semantics                                                                     | Low                        | `includes` check before push; test that duplicates are not added                                                                                            |
| Large `nodes.test.ts` (879 lines) and `researchFlow.test.ts` (844 lines) edited in many tasks                       | Med                        | Struct task edits only construction sites; keep diffs mechanical                                                                                            |
| Mixed v1/v2 `Trace` types cause type errors at call boundaries (e.g. `asRecord(raw, fmsg, trc)`)                    | Low                        | Struct files stay entirely v1 in Phase 1; `parse.ts` stays v1 until T10-T12, so T2/T3 must not import it                                                    |
| `typescript ^7` / Zod 4 version quirks                                                                              | Low                        | `pnpm build` after each task                                                                                                                                |

## Decisions (resolved by human)

1. Zod only for parsed data; runtime objects (`Shared`, `ChatRequest`) keep classes with `static new()`. Parsed structs have no zero values; absent pendings are `null`; `explored` becomes an array.
2. At the end, rename `unhappy-v2` to `unhappy` (alias the v2 tarball under the name `unhappy`) and remove v1. T12 includes a global import rename `"unhappy-v2"` to `"unhappy"`.
3. State version stays 5; `state.json` stays byte-compatible.
4. Validation error text may change to Zod style.
5. One commit per task.
