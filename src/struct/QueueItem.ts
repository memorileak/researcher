import {assert, Trace} from "unhappy";
import {asRecord, isNonEmptyString} from "../lib/parse.js";

export class QueueItem {
  query: string | undefined;
  parentQuery: string | undefined;
  parentSummary: string | undefined;
  rootQuery: string | undefined;
  decomposed: boolean | undefined;
  splitFrom: string | undefined;

  static new(): QueueItem {
    const o = new QueueItem();
    o.query = undefined;
    o.parentQuery = undefined;
    o.parentSummary = undefined;
    o.rootQuery = undefined;
    o.decomposed = undefined;
    o.splitFrom = undefined;
    return o;
  }

  static parse(raw: unknown): QueueItem {
    const fmsg = (...m: (string | Trace)[]) =>
      `[QueueItem.parse] ${m.join("; ")}`;
    const trc = Trace.new();
    trc.push("raw", raw);
    const rec = asRecord(raw, fmsg, trc);

    const {query, parentQuery, parentSummary} = rec;
    const {rootQuery, decomposed, splitFrom} = rec;
    assert(isNonEmptyString(query), fmsg("Invalid query", trc));
    assert(typeof parentQuery === "string", fmsg("Invalid parentQuery", trc));
    assert(
      typeof parentSummary === "string",
      fmsg("Invalid parentSummary", trc),
    );
    assert(isNonEmptyString(rootQuery), fmsg("Invalid rootQuery", trc));
    assert(typeof decomposed === "boolean", fmsg("Invalid decomposed", trc));
    assert(typeof splitFrom === "string", fmsg("Invalid splitFrom", trc));

    const o = QueueItem.new();
    o.query = query;
    o.parentQuery = parentQuery;
    o.parentSummary = parentSummary;
    o.rootQuery = rootQuery;
    o.decomposed = decomposed;
    o.splitFrom = splitFrom;
    return o;
  }
}
