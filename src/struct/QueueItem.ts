import {assert, Trace} from "unhappy";
import {asRecord, isNonEmptyString} from "../lib/parse.js";

export class QueueItem {
  query: string;
  parentQuery: string;
  parentSummary: string;
  rootQuery: string;
  decomposed: boolean;
  splitFrom: string;

  constructor() {
    this.query = "";
    this.parentQuery = "";
    this.parentSummary = "";
    this.rootQuery = "";
    this.decomposed = false;
    this.splitFrom = "";
  }

  static new(): QueueItem {
    return new QueueItem();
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
