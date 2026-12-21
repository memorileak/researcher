import {assert, Trace} from "unhappy";
import {asRecord, isNonEmptyString} from "../lib/parse.js";

export class Decomposition {
  atomic: boolean | undefined;
  subQueries: string[] | undefined;

  static new(): Decomposition {
    const o = new Decomposition();
    o.atomic = undefined;
    o.subQueries = undefined;
    return o;
  }

  static parse(raw: unknown): Decomposition {
    const fmsg = (...m: (string | Trace)[]) =>
      `[Decomposition.parse] ${m.join("; ")}`;
    const trc = Trace.new();
    trc.push("raw", raw);
    const rec = asRecord(raw, fmsg, trc);

    const {atomic, subQueries} = rec;
    assert(typeof atomic === "boolean", fmsg("Invalid atomic", trc));
    assert(Array.isArray(subQueries), fmsg("Invalid subQueries", trc));
    assert(
      subQueries.every(isNonEmptyString),
      fmsg("subQueries must be non-blank strings", trc),
    );
    assert(
      !atomic || subQueries.length === 0,
      fmsg("atomic is true but subQueries is not empty", trc),
    );
    assert(
      atomic || subQueries.length > 0,
      fmsg("atomic is false but subQueries is empty", trc),
    );

    const o = Decomposition.new();
    const isRewrite = subQueries.length === 1;
    o.atomic = atomic || isRewrite;
    o.subQueries = o.atomic ? [] : subQueries.map((q: string) => q.trim());
    return o;
  }
}
