import {assert, Trace} from "unhappy";
import {asRecord, isNonEmptyString} from "../lib/parse.js";

export class SearchResult {
  title: string | undefined;
  url: string | undefined;
  description: string | undefined;

  static new(): SearchResult {
    const o = new SearchResult();
    o.title = undefined;
    o.url = undefined;
    o.description = undefined;
    return o;
  }

  static parse(raw: unknown): SearchResult {
    const fmsg = (...m: (string | Trace)[]) =>
      `[SearchResult.parse] ${m.join("; ")}`;
    const trc = Trace.new();
    trc.push("raw", raw);
    const rec = asRecord(raw, fmsg, trc);

    const {title, url, description} = rec;
    assert(typeof title === "string", fmsg("Invalid title", trc));
    assert(isNonEmptyString(url), fmsg("Invalid url", trc));
    assert(
      description === undefined || typeof description === "string",
      fmsg("Invalid description", trc),
    );

    const o = SearchResult.new();
    o.title = title;
    o.url = url;
    o.description = description ?? "";
    return o;
  }
}
