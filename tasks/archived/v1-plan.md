# Implementation Plan: Researcher Agent — V1

Source spec: SPEC.md (approved). Tasks are tracked in `tasks/todo.md`.

## Overview

A CLI agent that explores research queries breadth-first with a human review step per iteration, persists state to `data/<slug>/state.json` after each step, and writes a final Markdown report (with a code-built Sources section, and map-reduce when summaries exceed the context budget). Built on the vendored PocketFlow, with `unhappy` error handling.

## Architecture Decisions

- **Bottom-up by dependency:** structs → file/CLI/HTTP libs → pure report logic → nodes → flow → entry. Every layer is testable without the layers above it.
- **Pure logic is separated from I/O:** prompt building, review-file render/parse, token estimation, batching and Sources rendering are pure functions with unit tests. Node code stays thin.
- **I/O behind injectable seams:** `fetch` and the user-input reader are passed in (through `Env`/`Shared`), so integration tests run the whole flow with stubs and no network.
- **State is the single persisted object** (`ResearchState`, version 1). Writes are atomic (temp file + rename). `pendingReview` gives a resume point after the expensive Brave and LLM calls.
- **Tests:** `node:test` on tsc output in `dist/`. No new deps beyond `@types/node`.
- **Report:** `ReportNode` decides single call vs. map-reduce using `lib/tokens.ts`. Sources are appended by code.

## Dependency Graph

```
T1 toolchain
 └─ T2 simple structs ─┬─ T3 state structs ─ T4 store
                       ├─ T5 cli/env
                       ├─ T6 brave ┐
                       ├─ T7 llm   ├─ T8 prompts ─┐
                       └─ T9 review file         │
                       T10 tokens ─ T11 mapReduce ─ T12 sources
                                                   │
 nodes: T13 Init, T14 Pick+Search, T15 Summarize, T16 Review, T17 Enqueue, T18 Report
 T19 flow + index.ts ─ T20 integration tests ─ T21 docs/smoke
```

Parallelizable after T3: T5, T6, T7, T9, T10 are independent of each other.

## Task List

See `tasks/todo.md` for the full checklist with acceptance criteria and verification per task.

### Phase 1: Foundation (T1–T4)

### Phase 2: I/O libraries and pure helpers (T5–T9)

### Phase 3: Report logic (T10–T12)

### Phase 4: Nodes (T13–T18)

### Phase 5: Flow, entry, end-to-end (T19–T21)

## Risks and Mitigations

| Risk                                                                                                             | Impact | Mitigation                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------- |
| TypeScript 7 (`tsc` native preview) behaves differently with `node:test` types or `nodenext`                     | Med    | T1 proves the toolchain with a trivial passing test before anything else                                            |
| `pocketflow.ts` is vendored with loose typing (`exec`/`post` take `unknown`); shared-state typing may be awkward | Med    | Nodes narrow `prepRes`/`execRes` through struct `parse`; no `as` (spec rule). Prove in T14 (the first node)         |
| `exactOptionalPropertyTypes` + the `new()` pattern with `undefined` fields makes field types verbose             | Low    | Fields are `T \| undefined` as in AGENTS.md; `parse` returns fully set instances                                    |
| LLM returns non-JSON or fenced JSON                                                                              | Med    | Parser strips a single ```json fence, then `JSON.parse` in `attemptSync`; otherwise fail loudly (spec criterion 10) |
| Resume correctness, since `PickQueryNode` mutates memory only                                                    | High   | T13/T20 tests kill and resume at each persisted boundary                                                            |
| Map-reduce infinite loop or no shrink                                                                            | Med    | The no-shrink check fails loudly (T11 test)                                                                         |
| Token estimate too optimistic for non-English text                                                               | Low    | The 1.5 tokens/word constant is conservative; tunable later                                                         |

## Open Questions

None blocking. Assumptions recorded in SPEC.md (constants, Sources not counted against the word limit, user-supplied `LLM_CONTEXT_TOKENS`).
