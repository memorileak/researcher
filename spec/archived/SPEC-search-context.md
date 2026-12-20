# Spec Delta: Brave LLM Context search

Status: implemented

Original spec: `SPEC.md` (V1). Depends on nothing in `SPEC-providers.md`, but is built after it. Written against the Brave docs read on 2026-12-19 (`/res/v1/llm/context`).

## Objective

Replace the classic Brave web-search call (title, URL, one short description) with the LLM Context endpoint, which returns extracted page chunks. Summaries then rest on real page content. The user is on the free Search plan and has confirmed LLM Context is available.

## Current Behavior

`src/lib/brave.ts` calls `GET /res/v1/web/search?q&count` and parses `web.results[]` into `SearchResult {title, url, description}`. `searchTopK` is the result count (capped at 20). `Finding` and `pendingReview` store these results in `state.json`. The Sources section lists `title` + `url` per finding.

## New Behavior

### Request

`GET https://api.search.brave.com/res/v1/llm/context` with header `X-Subscription-Token` and `Accept: application/json`. Query parameters:

| Param                      | Value                                                                                   |
| -------------------------- | --------------------------------------------------------------------------------------- |
| `q`                        | the query (must be 1–600 chars and ≤ 75 words; longer is a clear error before the call) |
| `maximum_number_of_urls`   | `searchTopK` (range 1–50)                                                               |
| `maximum_number_of_tokens` | config `maxContextTokens` (range 1024–32768, default 16384)                             |

`count`, `maximum_number_of_tokens_per_url` and the rest stay unset (the docs say the defaults are tuned). No fallback to the old endpoint, no flag.

### Config

- `searchTopK` keeps its name and default (10); its valid range is now 1–50 (was capped at 20). Out of range fails in `Config.parse`.
- New `maxContextTokens`, flag `--max-context-tokens`, default 16384, valid 1024–32768. Stored in `state.json` config like the others and overridable on resume.

### Parsing and structs

- Response: `grounding.generic[]` items `{url, title, snippets[]}`; `sources[url]` metadata is optional and unused except as a fallback title.
- `SearchResult` becomes `{title, url, snippets: string[]}`. Snippets may be plain text or JSON-serialized tables/code; they are passed to the LLM as-is.
- `grounding.poi` and `grounding.map` are ignored: they are only populated when local recall is active (location headers or `enable_local`), which we never send, and `map` is `[]` otherwise.
- An empty `grounding.generic` on a 200 means no relevant content: the result list is empty and the prompt says "(no results)", as today. HTTP 500 is an error, not "no results".

### Prompt and budget

- `renderResults` prints per result: title, URL, then its snippets.
- Search input is bounded by `maxContextTokens`. The startup budget check in `InitNode` grows: `maxContextTokens + maxSummaryWords tokens + overhead` must fit `LLM_CONTEXT_TOKENS`, else fail before any API call or state write (same style as today's report-budget check).
- The report and map-reduce stages are unchanged: they only see summaries and URLs, never snippets.

### State and Sources

- `state.json` grows, since each finding keeps its results with snippets. This is deliberate: the user needs them for auditing. `Finding.results` and `pendingReview` both store `{title, url, snippets}`.
- Old `state.json` files (results with `description`) are **rejected** with a clear error ("state file from an older version; start a new research"), not migrated.
- The Sources section is unchanged in format.

### Errors

HTTP 422 (bad parameter) and other non-2xx fail with the status and a short body excerpt. 429 fails with a clear rate-limit message. Retries are deferred.

## Success Criteria

1. The request uses the LLM Context URL, the `X-Subscription-Token` header, `q`, `maximum_number_of_urls=searchTopK` and `maximum_number_of_tokens=maxContextTokens`, and nothing else.
2. A stubbed response is parsed into `SearchResult` with title, URL and snippets; the summarize prompt contains each result's snippets.
3. Empty `grounding.generic` on 200 gives an empty list and still produces a finding; a 500 or 422 gives an error with context.
4. `searchTopK` outside 1–50 or `maxContextTokens` outside 1024–32768 is rejected at parse. A query over 75 words or 600 chars fails clearly.
5. A too-small `LLM_CONTEXT_TOKENS` for `maxContextTokens` fails at startup with no API call and no state file.
6. Committed findings in `state.json` keep each result's snippets (for auditing); a crash between search and review resumes from `pendingReview` without a new search or LLM call.
7. An old-format `state.json` is rejected with the clear message.
8. The final report still ends with a Sources section listing every finding's URLs.
9. All existing tests are updated and pass; new tests use stubbed `fetch` only.

## Boundaries

- Always: keep Brave key out of traces; parse the response as `unknown`.
- Ask first: enabling Goggles, freshness, country/lang, or local recall options (all deferred); adding fetch retries.
- Never: call the old `/web/search` endpoint; hit the real API in tests.

## Out of Scope (Deferred)

- `freshness`, `country`, `search_lang`, `context_threshold_mode`, Goggles, `enable_source_metadata`.
- Retry/backoff on 429 and 5xx; client-side rate limiting.
- Fetching full pages ourselves; the Summarizer and Answers endpoints.

## Open Questions

- None. Resolved: the free-plan rate limit is not a concern (user reports 50 requests/second); `maxContextTokens` default is 16384 and configurable; snippets are kept for auditing; `poi` and `map` are ignored.
