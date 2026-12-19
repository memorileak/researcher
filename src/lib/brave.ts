import {assert, attempt, str, Trace} from "unhappy";
import type {Env} from "../struct/Env.js";
import {SearchResult} from "../struct/SearchResult.js";
import type {FetchFn} from "../struct/Shared.js";

const BRAVE_URL = "https://api.search.brave.com/res/v1/web/search";
const BRAVE_MAX_COUNT = 20;

export async function braveSearch(
  env: Env,
  query: string,
  topK: number,
  fetchFn: FetchFn,
): Promise<SearchResult[]> {
  const fmsg = (...m: (string | Trace)[]) => `[braveSearch] ${m.join("; ")}`;
  const trc = Trace.new();
  trc.pushEntries({query, topK});
  assert(env.braveApiKey !== undefined, fmsg("No Brave API key", trc));
  const apiKey = env.braveApiKey;

  const url = new URL(BRAVE_URL);
  url.searchParams.set("q", query);
  url.searchParams.set("count", String(Math.min(topK, BRAVE_MAX_COUNT)));

  const body = await attempt<unknown>(fmsg("Request", trc), async () => {
    const res = await fetchFn(url, {
      headers: {"Accept": "application/json", "X-Subscription-Token": apiKey},
    });
    assert(res.ok, fmsg(`HTTP ${str(res.status)}`));
    return res.json();
  });
  return attempt(fmsg("Parse response", trc), async () =>
    parseResults(body).slice(0, topK),
  );
}

function parseResults(body: unknown): SearchResult[] {
  const fmsg = (...m: (string | Trace)[]) => `[parseResults] ${m.join("; ")}`;
  assert(typeof body === "object" && body !== null, fmsg("Body not an object"));
  const web: unknown = "web" in body ? body.web : undefined;
  if (web === undefined) return [];

  assert(typeof web === "object" && web !== null, fmsg("web not an object"));
  const results: unknown = "results" in web ? web.results : undefined;
  assert(Array.isArray(results), fmsg("web.results not an array"));
  return results.map((r: unknown) => SearchResult.parse(r));
}
