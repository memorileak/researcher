import {assert, attemptSync, Trace} from "unhappy";
import {asRecord, isNonEmptyString, isStringArray} from "../lib/parse.js";
import {SearchResult} from "./SearchResult.js";

export class Finding {
  query: string | undefined;
  parentQuery: string | undefined;
  rootQuery: string | undefined;
  summary: string | undefined;
  background: string | undefined;
  results: SearchResult[] | undefined;
  recommendedQueries: string[] | undefined;

  static new(): Finding {
    const o = new Finding();
    o.query = undefined;
    o.parentQuery = undefined;
    o.rootQuery = undefined;
    o.summary = undefined;
    o.background = undefined;
    o.results = undefined;
    o.recommendedQueries = undefined;
    return o;
  }

  static parse(raw: unknown): Finding {
    const fmsg = (...m: (string | Trace)[]) =>
      `[Finding.parse] ${m.join("; ")}`;
    const trc = Trace.new();
    trc.push("raw", raw);
    const rec = asRecord(raw, fmsg, trc);

    const {query, parentQuery, rootQuery, summary, background} = rec;
    const {results, recommendedQueries} = rec;
    assert(isNonEmptyString(query), fmsg("Invalid query", trc));
    assert(typeof parentQuery === "string", fmsg("Invalid parentQuery", trc));
    assert(isNonEmptyString(rootQuery), fmsg("Invalid rootQuery", trc));
    assert(typeof summary === "string", fmsg("Invalid summary", trc));
    assert(typeof background === "string", fmsg("Invalid background", trc));
    assert(Array.isArray(results), fmsg("Invalid results", trc));
    assert(
      isStringArray(recommendedQueries),
      fmsg("Invalid recommendedQueries", trc),
    );

    const o = Finding.new();
    o.query = query;
    o.parentQuery = parentQuery;
    o.rootQuery = rootQuery;
    o.summary = summary;
    o.background = background;
    o.results = results.map((r: unknown, i: number) =>
      attemptSync(fmsg(`Parse results[${i}]`, trc), () =>
        SearchResult.parse(r),
      ),
    );
    o.recommendedQueries = recommendedQueries;
    return o;
  }
}
