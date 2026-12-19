import {Trace} from "unhappy";
import {asRecord} from "../lib/parse.js";
import {Finding} from "./Finding.js";
import {QueueItem} from "./QueueItem.js";

export class PendingReview {
  item: QueueItem | undefined;
  finding: Finding | undefined;

  static new(): PendingReview {
    const o = new PendingReview();
    o.item = undefined;
    o.finding = undefined;
    return o;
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
