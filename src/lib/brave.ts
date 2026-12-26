import {assert, attempt, attemptSync, tracer} from "unhappy";
import {isNonEmptyString} from "./parse.js";
import type {Env} from "../struct/Env.js";
import {SearchResult} from "../struct/SearchResult.js";
import type {FetchFn} from "../struct/Shared.js";
import {fetchJson} from "./providers/http.js";
import {parseWith} from "./zodParse.js";
import {countWords} from "./tokens.js";

const BRAVE_URL = "https://api.search.brave.com/res/v1/llm/context";
const MAX_QUERY_CHARS = 600;
const MAX_QUERY_WORDS = 75;

export type SearchLimits = {topK: number; maxContextTokens: number};

export async function braveSearch(
  env: Env,
  query: string,
  limits: SearchLimits,
  fetchFn: FetchFn,
): Promise<SearchResult[]> {
  const {at} = tracer("braveSearch", {query, ...limits});
  const apiKey = env.braveApiKey;
  assert(at("Check API key"), isNonEmptyString(apiKey), "No Brave API key");
  assert(
    at("Check query length"),
    query.length <= MAX_QUERY_CHARS,
    "Query too long",
  );
  assert(
    at("Check query words"),
    countWords(query) <= MAX_QUERY_WORDS,
    "Query has too many words",
  );

  const url = new URL(BRAVE_URL);
  url.searchParams.set("q", query);
  url.searchParams.set("maximum_number_of_urls", String(limits.topK));
  url.searchParams.set(
    "maximum_number_of_tokens",
    String(limits.maxContextTokens),
  );

  const init = {
    headers: {"Accept": "application/json", "X-Subscription-Token": apiKey},
  };
  const body = await attempt(at("Request"), () =>
    fetchJson(url, init, fetchFn),
  );
  return attemptSync(at("Parse response"), () => parseResults(body));
}

function parseResults(body: unknown): SearchResult[] {
  const {at} = tracer("parseResults");
  assert(
    at("Check body"),
    typeof body === "object" && body !== null,
    "Body not an object",
  );
  const grounding: unknown = "grounding" in body ? body.grounding : undefined;
  assert(
    at("Check grounding"),
    typeof grounding === "object" && grounding !== null,
    "No grounding",
  );
  const generic: unknown =
    "generic" in grounding ? grounding.generic : undefined;
  assert(
    at("Check generic"),
    Array.isArray(generic),
    "grounding.generic not an array",
  );
  return generic.map((r: unknown, i: number) =>
    parseWith(at(`Parse result ${i}`), SearchResult, r),
  );
}
