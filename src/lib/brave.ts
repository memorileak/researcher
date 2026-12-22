import {assert, attempt, str, Trace} from "unhappy";
import {isNonEmptyString} from "./parse.js";
import type {Env} from "../struct/Env.js";
import {SearchResult} from "../struct/SearchResult.js";
import type {FetchFn} from "../struct/Shared.js";
import {countWords} from "./tokens.js";

const BRAVE_URL = "https://api.search.brave.com/res/v1/llm/context";
const MAX_QUERY_CHARS = 600;
const MAX_QUERY_WORDS = 75;
const BODY_EXCERPT = 300;

export type SearchLimits = {topK: number; maxContextTokens: number};

export async function braveSearch(
  env: Env,
  query: string,
  limits: SearchLimits,
  fetchFn: FetchFn,
): Promise<SearchResult[]> {
  const fmsg = (...m: (string | Trace)[]) => `[braveSearch] ${m.join("; ")}`;
  const trc = Trace.new();
  trc.pushEntries({query, ...limits});
  assert(isNonEmptyString(env.braveApiKey), fmsg("No Brave API key", trc));
  const apiKey = env.braveApiKey;
  assert(query.length <= MAX_QUERY_CHARS, fmsg("Query too long", trc));
  assert(
    countWords(query) <= MAX_QUERY_WORDS,
    fmsg("Query has too many words", trc),
  );

  const url = new URL(BRAVE_URL);
  url.searchParams.set("q", query);
  url.searchParams.set("maximum_number_of_urls", String(limits.topK));
  url.searchParams.set(
    "maximum_number_of_tokens",
    String(limits.maxContextTokens),
  );

  const body = await attempt<unknown>(fmsg("Request", trc), async () => {
    const res = await fetchFn(url, {
      headers: {"Accept": "application/json", "X-Subscription-Token": apiKey},
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      assert(
        false,
        fmsg(`HTTP ${str(res.status)}`, text.slice(0, BODY_EXCERPT)),
      );
    }
    return res.json();
  });
  return attempt(fmsg("Parse response", trc), async () => parseResults(body));
}

function parseResults(body: unknown): SearchResult[] {
  const fmsg = (...m: (string | Trace)[]) => `[parseResults] ${m.join("; ")}`;
  assert(typeof body === "object" && body !== null, fmsg("Body not an object"));
  const grounding: unknown = "grounding" in body ? body.grounding : undefined;
  assert(
    typeof grounding === "object" && grounding !== null,
    fmsg("No grounding"),
  );
  const generic: unknown =
    "generic" in grounding ? grounding.generic : undefined;
  assert(Array.isArray(generic), fmsg("grounding.generic not an array"));
  return generic.map((r: unknown) => SearchResult.parse(r));
}
