# Spec Delta: Review preview shows the current query and summary

Status: implemented

Base: SPEC.md (V1, "Review file format" and `ReviewQueriesNode`), SPEC-review-commands.md. Next minor version, change 2 of 2. Independent of SPEC-depth-first.md.

## Objective

When the user reviews the next queries, they should see which query these came from and what was found, so they can judge the recommendations without opening `state.json`. Sections of the preview should be visibly separated.

## Current Behavior

- The console message (`reviewMessage`) lists the numbered recommended queries and the instructions, with no blank lines.
- `next-queries.conf` (`renderReviewFile`) has the recommended list, the explored list and the instructions as `#` comments, with only bare `#` lines between them.
- Neither shows the current query or its summary.

## New Behavior

Both outputs get the current query (`pendingReview.item.query`) and its summary (`pendingReview.finding.summary`), and blank lines between sections. The `background` text is not shown.

The summary in the preview is truncated to 100 words (a constant `PREVIEW_SUMMARY_WORDS = 100` in `lib/review.ts`). Words are counted by splitting on whitespace, as in `lib/tokens.ts`. If the summary has more words, the first 100 are kept, whitespace and line breaks inside them are kept as written, and ` …` is appended. A summary of 100 words or fewer is shown whole. Only the preview is truncated: the stored finding and the report keep the full summary.

Console message, in order, each section followed by one empty line:

```
Current query: <query>

Summary:
<summary>

The following are the recommended queries to explore further:
1. ...
2. ...

Please edit them as needed in the file `<file>` and save it.
Each next query should be provided in a new line.
Lines starting with `#` will be ignored.

Once you are done, please type 'done' here to continue the research process.
Or type 'stop' to go no further on this route (queued queries are still explored),
or 'end' to skip all queued queries and write the final report now.
```

Review file (`next-queries.conf`), every line before the query list stays a `#` comment, and an empty section is separated by a `#` line:

```
# Current query: <query>
#
# Summary:
# <summary, each line prefixed with "# ">
#
# The following are the recommended queries to explore further:
# 1. ...
#
# Already explored queries:
# - ...
#
# Edit the list below. One query per line.
# Lines starting with '#' are ignored.
# An empty list adds no new queries; queued queries are still explored.
Recommended Query 1
Recommended Query 2
```

Rules:

- The truncated summary is used in both outputs. A multi-line summary is kept as written in the console. In the file each line, including blank ones, is prefixed with `# ` (blank becomes `#`) so it can never be read as a query. The current query is collapsed to one line, as the other entries are.
- The query lines after the instructions stay plain, and `parseReviewFile` is unchanged. The summary can never leak into the next queries.
- The re-prompt text in `waitForReview` is unchanged.
- No change to the flow, state or config.

## Success Criteria

1. The console message contains the current query and the summary (at most 100 words, then ` …`) before the recommended queries, with an empty line between sections.
2. The review file contains the current query and the summary as `#` lines, and `parseReviewFile` on the rendered file returns exactly the recommended queries, even when the summary contains lines starting with text that looks like a query, blank lines, or `#`.
3. An empty recommended list still renders `(none)` in the console and nothing after the instructions in the file.
4. `reviewMessage` and `renderReviewFile` take the current query and summary as inputs (a typed object once there are more than 3 parameters). `ReviewQueriesNode.prep` supplies them from `pendingReview`.
5. Existing review tests are updated, and new unit tests cover the points above. `README.md` is updated if it shows the preview. `pnpm build` and `pnpm test` pass.

## Boundaries

Deltas only; everything else inherits from SPEC.md.

- Ask first: showing `background` or the search results in the preview.
- Never: change how the file is parsed after `done`.

## Out of Scope (Deferred)

- Showing the parent query and parent summary: not requested.
- Showing `background` or the source URLs in the preview: not requested.
- Making the preview length configurable: fixed at 100 words.

## Open Questions

None. Decided after review: truncate the preview summary at 100 words.
