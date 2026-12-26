# Implementation Plan: Named assert conditions

Source spec: none (internal refactor; rule from AGENTS.md "Linear, readable code" rule 8)

## Overview

AGENTS.md says an `assert(...)` with a compound condition (`&&`, `||`) must be split into a type guard or named boolean, named by intent. A survey of `src/` (non-test) finds 14 violating asserts in 7 files. Most repeat a few shapes, so we add shared guards to the existing `src/lib/parse.ts` (which already holds `isNonEmptyString`, `isStringArray`) and use them. Behaviour and error messages do not change.

## Findings (violating asserts)

| Shape                                                            | Where                                                               | Replacement                                      |
| ---------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------ |
| `typeof x === "object" && x !== null`                            | brave.ts (x2), openaiChat.ts (x3), openaiResponses.ts, anthropic.ts | `isObject` (type guard, `object`)                |
| `typeof raw === "object" && raw !== null && !Array.isArray(raw)` | prompt.ts:78                                                        | `isRecord` (non-array object)                    |
| `typeof s === "string" && s.trim() !== ""`                       | openaiChat.ts:51, prompt.ts:86                                      | existing `isNonEmptyString`                      |
| `Array.isArray(a) && a.length > 0`                               | openaiChat.ts:32                                                    | `isNonEmptyArray`                                |
| `!enrich \|\| typeof background === "string"`                    | prompt.ts:96                                                        | local named fn `isBackgroundPresentWhenEnriched` |
| `!(values.enrich === true && values["no-enrich"] === true)` (x2) | Command.ts:87, 92                                                   | `areFlagsExclusive(a, b)` local to Command.ts    |

Also noted (not asserts, out of scope): guard-clause `if (typeof item !== "object" || item === null)` in openaiResponses.ts:41 and anthropic.ts:49 could reuse `isObject`; included as an optional cleanup in Task 2 since it is the same predicate.

## Architecture Decisions

- Extend `src/lib/parse.ts` instead of adding a file: it is already the home of reusable type guards. Add a `parse.test.ts` next to it.
- Guards narrow types (`v is ...`) so existing narrowing after `assert` keeps working. `isObject` narrows to `object` because callers then use `"key" in body`.
- One-off conditions (prompt.ts enrich rule, Command.ts flag conflict) stay local, named by intent, rather than polluting the shared file.
- Pure refactor: assert messages and trace names unchanged.

## Dependency graph

parse.ts guards (+ tests) -> providers/brave/prompt asserts; Command.ts and prompt.ts local helpers are independent of it.

## Task List

See tasks/archived/assert-rule-todo.md.

### Phase 1: Foundation

- Task 1: shared guards in parse.ts with tests

### Checkpoint: Foundation

### Phase 2: Apply (vertical, one consumer area each)

- Task 2: provider response parsing (openaiChat, openaiResponses, anthropic)
- Task 3: brave.ts and prompt.ts
- Task 4: Command.ts flag-conflict helper
- Task 5: automated check that fails `pnpm test` on compound assert conditions

### Checkpoint: Complete

- Automated check (decided with human): a single dev script `script/chkassrt.js`, not in `src/`, so it is not compiled into `dist/`. Run it to scan the `src/**/*.ts` files (excluding `*.test.ts`) for `assert(...)` calls with a complex condition and list every violation as `file:line`. Exit code 0 when there are none, 1 otherwise. TypeScript 7 has no JS compiler API, so it is a text scanner: blank out strings, template literals and comments, find `assert(` calls (not `.assert(` or declarations), split top-level args by balanced parens, flag `&&`/`||` in the 2nd arg. Wired into `pnpm test` (before the tests) and a `pnpm lint:assert` script. No unit tests for the scanner (decided with human); it is verified manually and by the repo scan.

## Risks and Mitigations

| Risk                                                                                       | Impact | Mitigation                                                                                    |
| ------------------------------------------------------------------------------------------ | ------ | --------------------------------------------------------------------------------------------- |
| Type narrowing lost (`object` vs record) breaks `"x" in body` code                         | Med    | build after each task; `isObject` returns `v is object`                                       |
| Behaviour drift in error messages                                                          | Low    | keep messages; existing tests cover them                                                      |
| Missed violations (multi-line asserts)                                                     | Low    | scanner handles multi-line calls; Task 5 enforces it                                          |
| Text scanner false positives/negatives (`&&` in strings, nested parens, arrow fns in args) | Med    | blank strings/comments first; verify manually with seeded violations; keep rule: 2nd arg only |

## Open Questions

- Resolved: the two guard clauses also switch to `isObject` (yes). Automated check added as Task 5.
