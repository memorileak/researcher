import {assert, Trace} from "unhappy";
import {asRecord, isStringArray} from "../lib/parse.js";
import {QueueItem} from "./QueueItem.js";

export class PendingDecomposition {
  item: QueueItem;
  subQueries: string[];

  constructor() {
    this.item = QueueItem.new();
    this.subQueries = [];
  }

  static new(): PendingDecomposition {
    return new PendingDecomposition();
  }

  isPending(): boolean {
    return this.item.query !== "";
  }

  static parse(raw: unknown): PendingDecomposition {
    const fmsg = (...m: (string | Trace)[]) =>
      `[PendingDecomposition.parse] ${m.join("; ")}`;
    const trc = Trace.new();
    trc.push("raw", raw);
    const rec = asRecord(raw, fmsg, trc);

    const {subQueries} = rec;
    assert(isStringArray(subQueries), fmsg("Invalid subQueries", trc));

    const o = PendingDecomposition.new();
    o.item = QueueItem.parse(rec["item"]);
    o.subQueries = subQueries;
    return o;
  }
}
