# Spec Delta: Tuned defaults for a 1M-token model

Status: implemented

## Objective

Retune the default option values for the intended use: a research model with about 1M tokens of context, and a final report that takes at most 30 minutes to read. Only default values change. Option names, ranges, and the state schema stay as they are.

## Current Behavior

Defaults (SPEC.md, README.md) are sized for a ~20k-token model: `searchTopK` 10, `maxContextTokens` 16384, `maxSummaryWords` 500, `maxRecommendedQueries` 5, `maxFinalReportWords` 5000, `maxBackgroundWords` 200, `enrich` on.

## New Behavior

Reasoning:

- **Reading time.** Careful reading of technical prose is about 200 words/minute, so 30 minutes is about 6000 words. Word limits are soft (models overshoot by 10-20%), so the target is set with headroom below 6000. The Sources section is on top of the target, but it is links to scan, not text to read.
- **Search input.** Brave's hard caps are 50 URLs and 32768 tokens per query. A 1M window can take the maximum, and more source text per query gives better summaries. The Brave cap, not the model, is the limit here.
- **Summaries and report.** With 1M tokens the report budget is about 990k tokens, so hundreds of notes fit without map-reduce. Notes can therefore be richer, and map-reduce stays an edge case.

| Option                  | Old   | New      | Why                                                                                    |
| ----------------------- | ----- | -------- | -------------------------------------------------------------------------------------- |
| `searchTopK`            | 10    | 20       | Brave's own default; wider source coverage per query.                                  |
| `maxContextTokens`      | 16384 | 32768    | Brave's maximum; affordable at 1M.                                                     |
| `maxSummaryWords`       | 500   | 700      | More detail kept per finding; the report has room.                                     |
| `maxRecommendedQueries` | 5     | 5        | Unchanged. The user reviews every list, so more is a burden, not a benefit.            |
| `maxFinalReportWords`   | 5000  | **4500** | About 22 minutes at 200 wpm; about 27 even with a 20% overshoot, so it stays under 30. |
| `maxBackgroundWords`    | 200   | 200      | Unchanged. Background is a supplement, not the main content.                           |
| `enrich`                | on    | on       | Unchanged.                                                                             |

Startup check with the new defaults: `32768 + 1.5×700 + 1000 = 34818 <= LLM_CONTEXT_TOKENS`. A model with a context window under about 35k now fails at startup unless the user lowers `--max-context-tokens`. This is a deliberate effect of tuning for 1M. The README says so and gives the lowering advice.

`LLM_MAX_OUTPUT_TOKENS`: no default change. The target model has a 128k output limit, but a 4500-word report is about 6750 tokens and a summary plus background is about 1350, so the limit is never close. The Anthropic default of 16384 is about 2.4x the report, which leaves room for reasoning tokens. It is not raised to 128k because large non-streaming requests can be rejected and the tool does not stream. Other providers send no cap unless the user sets one.

## Success Criteria

- `Config.defaults()` and `Config.parse({})` return the values in the table.
- Existing ranges are unchanged (`searchTopK` 1-50, `maxContextTokens` 1024-32768).
- `USAGE` in `Command.ts`, `README.md`, and `SPEC.md` show the new defaults and the new 34818 figure.
- Tests that assert old defaults are updated; tests that need small limits pass explicit flags and do not rely on defaults.
- Must NOT change: option names, ranges, state version, or the saved config of existing runs (a resumed run keeps its saved values).

## Boundaries

- Ask first: moving any default outside the table, or changing `maxFinalReportWords` again (report length is a product decision).
- Never: change ranges or the token estimate constants in this delta.

## Decisions

- `maxFinalReportWords` is 4500 for more reading-time margin.
- A model with a context window under about 35k fails at startup, as today. No automatic lowering of `maxContextTokens`.
- The target model has 1M context and 128k max output; no further default changes follow from it.
