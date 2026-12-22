import {Trace} from "unhappy";
import {asRecord} from "../lib/parse.js";
import {Finding} from "./Finding.js";
import {QueueItem} from "./QueueItem.js";

export class PendingReview {
  item: QueueItem;
  finding: Finding;

  constructor() {
    this.item = QueueItem.new();
    this.finding = Finding.new();
  }

  static new(): PendingReview {
    return new PendingReview();
  }

  isPending(): boolean {
    return this.item.query !== "";
  }

  static parse(raw: unknown): PendingReview {
    const fmsg = (...m: (string | Trace)[]) =>
      `[PendingReview.parse] ${m.join("; ")}`;
    const trc = Trace.new();
    trc.push("raw", raw);
    const rec = asRecord(raw, fmsg, trc);

    const o = PendingReview.new();
    o.item = QueueItem.parse(rec["item"]);
    o.finding = Finding.parse(rec["finding"]);
    return o;
  }
}
