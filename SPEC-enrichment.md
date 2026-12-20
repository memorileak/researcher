# Spec Delta: Model-knowledge enrichment (on by default)

Status: implemented

Original spec: `SPEC.md` (V1). Built after `SPEC-providers.md` and `SPEC-search-context.md`.

## Objective

Let the LLM add background from its general knowledge (definitions, context, concepts the pages assume) alongside the source-grounded summary. It is on by default and can be switched off with `--no-enrich`. The grounded summary, the parent-summary chain and the Sources section must stay trustworthy: enriched text is always separate and labelled as unsourced.

## Current Behavior

The summarize prompt asks only for a summary based on the search results, plus recommended queries. The LLM reply is `{summary, recommendedQueries}`. `Finding` stores `summary`. The report prompt receives all summaries.

## New Behavior

### Config

- New `maxBackgroundWords`, default 200, flag `--max-background-words`, same rules as the other word limits (positive integer, stored in `state.json`, overridable on resume; enforced by prompt only).
- New boolean `enrich`, default `true`. Flags: `--enrich` and `--no-enrich`. Stored in `state.json` config; resume keeps the saved value unless a flag overrides it.

### Summarize step

- Reply shape when `enrich` is on: `{summary, background, recommendedQueries}`. When off: `{summary, recommendedQueries}` as today (background stored as an empty string).
- Prompt rules when on:
  - `summary` uses only the search results.
  - `background` (at most `maxBackgroundWords`) uses general knowledge only for context that the results lack, and must not restate or contradict the results. If results and knowledge conflict, the results win.
  - `recommendedQueries` may use both.
- `Finding` gains `background: string`. Old `state.json` files are **rejected** (same message as in the search-context delta), not migrated.

### Error containment

- Only `summary` (never `background`) is stored as `parentSummary` and passed to child queries.
- The `maxSummaryWords` budget applies to `summary`; the background has its own cap, `maxBackgroundWords`. Both are enforced by prompt only, as in V1.

### Report

- The report prompt receives each finding's `summary` and, when non-empty, its `background` in separate, labelled blocks.
- The prompt instructs the model to place background content as labelled passages inside the relevant sections, each introduced by "Background (model knowledge, not sourced):", and never to cite a source URL for it. Sourced claims stay in the main sections.
- The input-budget estimate and map-reduce include background words. The map step condenses summary and background separately so the labels survive. The Sources section is unchanged and is still built by code.

## Success Criteria

1. Default run: the summarize prompt includes the background instruction and the reply is parsed with `background`.
2. `--no-enrich`: the prompt has no background instruction; findings have `background: ""`; the report has no "Background" section.
3. Child-query prompts contain the parent `summary` and never the parent `background`.
4. The report prompt labels background separately; a test checks the labelled blocks are present when background exists and absent when not.
5. Map-reduce preserves the separation: a test with a tiny `LLM_CONTEXT_TOKENS` checks the map prompts and the final prompt.
6. The `enrich` setting persists in `state.json` and is overridable on resume; the other config values are unchanged.
7. A reply missing `background` while `enrich` is on fails with a clear parse error (no silent default).
8. Existing tests are updated and pass; no real network in tests.

## Boundaries

- Always: keep the background out of `parentSummary`; label it in the report.
- Ask first: letting background influence which sources are listed.
- Never: add background text to the Sources section; present it as sourced.

## Out of Scope (Deferred)

- Verifying background claims against search results.
- A separate LLM call for enrichment (single call for now).
- Per-query toggling.

## Open Questions

- None. Resolved: `maxBackgroundWords` is a config value (default 200); background appears as labelled passages inside the relevant report sections.
