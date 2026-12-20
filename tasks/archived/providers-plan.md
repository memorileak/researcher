# Implementation Plan: Providers, Brave LLM Context, Enrichment

Sources: `SPEC-providers.md`, `SPEC-search-context.md`, `SPEC-enrichment.md` (all approved). Tasks are tracked in `tasks/todo.md`. The V1 plan is archived as `tasks/v1-plan.md` and `tasks/v1-todo.md`.

## Overview

Three independent deltas to the V1 agent, built in order: (A) multi-provider LLM calls, (B) Brave LLM Context search, (C) model-knowledge enrichment. Each ends with a checkpoint where the human reviews, and each leaves `pnpm test` green.

## Architecture Decisions

- **A: protocols vs presets.** Three protocol files (`openaiChat`, `openaiResponses`, `anthropic`) under `src/lib/providers/`. A `registry.ts` holds presets (protocol + base URL + headers). `makeChat(env, fetchFn)` keeps its signature, so nodes and `mapReduce` are untouched.
- **A: env parsing.** `Env.parse` resolves the provider, API style, headers, and output tokens once. Bad values fail at startup before any API call.
- **A: secrets.** Header values are never put in traces. The Copilot headers live in one constant block.
- **B: struct change drives the rest.** `SearchResult` becomes `{title, url, snippets}`. `ResearchState.version` bumps 1 → 2 so old files are rejected with a clear message. Snippets are kept in findings (audit).
- **B: budget.** The `InitNode` startup check also covers `maxContextTokens` plus summary words against `LLM_CONTEXT_TOKENS`.
- **C: Config grows.** `enrich` (bool, default true), `maxBackgroundWords` (default 200). `Finding.background`. State version bumps 2 → 3. Only `summary` flows to `parentSummary`.
- **C: report.** Notes carry labelled summary and background blocks, so the token estimate, map-reduce and final prompt all see them.
- Defensive style from AGENTS.md applies throughout: `unhappy`, classes with `new()`/`parse()`, no `any`/`as`, guard clauses.

## Dependency Graph

```
A1 Env fields ─ A2 openaiChat ─ A3 registry+llm.ts ─┬─ A4 openaiResponses
                                                    ├─ A5 anthropic
                                                    └─ A6 presets+ghcp+headers ─ A7 startup errors/docs
B1 Config (maxContextTokens, range) ─ B2 SearchResult+state v2 ─ B3 brave.ts ─ B4 prompt+budget ─ B5 integration
C1 Config (enrich, words) ─ C2 Finding+state v3 ─ C3 summarize prompt/parse ─ C4 report notes+map-reduce ─ C5 integration
```

A4, A5 and A6 are independent after A3. B and C are sequential (they share structs and prompts).

## Risks and Mitigations

| Risk                                                               | Impact | Mitigation                                                                      |
| ------------------------------------------------------------------ | ------ | ------------------------------------------------------------------------------- |
| Responses API reply shape differs from the assumption              | Med    | Verify against provider docs in A4 before coding; test with a realistic fixture |
| Copilot headers or auth stop working                               | Med    | `LLM_EXTRA_HEADERS` override; risk accepted by the user                         |
| Large snippets blow the model context                              | High   | `maxContextTokens` plus the startup budget check (B4)                           |
| Many existing tests encode the old `SearchResult`/`Finding` shapes | Med    | Update test helpers (`testUtil.ts`) in the first task of each struct change     |
| LLM omits `background`                                             | Low    | Strict parse with a clear error (no silent default)                             |

## Task List

See `tasks/todo.md`.

### Phase A: Providers (A1–A7), checkpoint A

### Phase B: Brave LLM Context (B1–B5), checkpoint B

### Phase C: Enrichment (C1–C5), checkpoint C
