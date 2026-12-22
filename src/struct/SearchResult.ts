import {assert, Trace} from "unhappy";
import {asRecord, isNonEmptyString, isStringArray} from "../lib/parse.js";

export class SearchResult {
  title: string;
  url: string;
  snippets: string[];

  constructor() {
    this.title = "";
    this.url = "";
    this.snippets = [];
  }

  static new(): SearchResult {
    return new SearchResult();
  }

  static parse(raw: unknown): SearchResult {
    const fmsg = (...m: (string | Trace)[]) =>
      `[SearchResult.parse] ${m.join("; ")}`;
    const trc = Trace.new();
    trc.push("raw", raw);
    const rec = asRecord(raw, fmsg, trc);

    const {title, url, snippets} = rec;
    assert(typeof title === "string", fmsg("Invalid title", trc));
    assert(isNonEmptyString(url), fmsg("Invalid url", trc));
    assert(isStringArray(snippets), fmsg("Invalid snippets", trc));

    const o = SearchResult.new();
    o.title = title;
    o.url = url;
    o.snippets = snippets;
    return o;
  }
}
