import {assert, Trace} from "unhappy";
import {asRecord, isPositiveInt} from "../lib/parse.js";

export class Config {
  searchTopK: number;
  maxContextTokens: number;
  maxSummaryWords: number;
  maxRecommendedQueries: number;
  maxFinalReportWords: number;
  maxBackgroundWords: number;
  enrich: boolean;
  breadthFirst: boolean;
  maxSubQueries: number;
  decompose: boolean;

  constructor() {
    this.searchTopK = 0;
    this.maxContextTokens = 0;
    this.maxSummaryWords = 0;
    this.maxRecommendedQueries = 0;
    this.maxFinalReportWords = 0;
    this.maxBackgroundWords = 0;
    this.enrich = false;
    this.breadthFirst = false;
    this.maxSubQueries = 0;
    this.decompose = false;
  }

  static new(): Config {
    return new Config();
  }

  static defaults(): Config {
    return Config.parse({});
  }

  static parse(raw: unknown): Config {
    const fmsg = (...m: (string | Trace)[]) => `[Config.parse] ${m.join("; ")}`;
    const trc = Trace.new();
    trc.push("raw", raw);
    const rec = asRecord(raw, fmsg, trc);

    const o = Config.new();
    o.searchTopK = positiveOrDefault(
      rec["searchTopK"],
      20,
      "searchTopK",
      1,
      50,
    );
    o.maxContextTokens = positiveOrDefault(
      rec["maxContextTokens"],
      32768,
      "maxContextTokens",
      1024,
      32768,
    );
    o.maxSummaryWords = positiveOrDefault(
      rec["maxSummaryWords"],
      700,
      "maxSummaryWords",
    );
    o.maxRecommendedQueries = positiveOrDefault(
      rec["maxRecommendedQueries"],
      5,
      "maxRecommendedQueries",
    );
    o.maxFinalReportWords = positiveOrDefault(
      rec["maxFinalReportWords"],
      4500,
      "maxFinalReportWords",
    );
    o.maxBackgroundWords = positiveOrDefault(
      rec["maxBackgroundWords"],
      200,
      "maxBackgroundWords",
    );
    const enrich = rec["enrich"];
    assert(
      enrich === undefined || typeof enrich === "boolean",
      fmsg("enrich must be a boolean", trc),
    );
    o.enrich = enrich ?? true;
    const breadthFirst = rec["breadthFirst"];
    assert(
      breadthFirst === undefined || typeof breadthFirst === "boolean",
      fmsg("breadthFirst must be a boolean", trc),
    );
    o.breadthFirst = breadthFirst ?? false;
    o.maxSubQueries = positiveOrDefault(
      rec["maxSubQueries"],
      10,
      "maxSubQueries",
    );
    const decompose = rec["decompose"];
    assert(
      decompose === undefined || typeof decompose === "boolean",
      fmsg("decompose must be a boolean", trc),
    );
    o.decompose = decompose ?? true;
    return o;
  }
}

function positiveOrDefault(
  v: unknown,
  dflt: number,
  name: string,
  min = 1,
  max = Number.MAX_SAFE_INTEGER,
): number {
  const fmsg = (...m: (string | Trace)[]) => `[Config.parse] ${m.join("; ")}`;
  if (v === undefined) {
    return dflt;
  }
  assert(
    isPositiveInt(v),
    fmsg("Must be a positive integer", `${name}=${JSON.stringify(v)}`),
  );
  assert(
    v >= min && v <= max,
    fmsg(`Must be between ${min} and ${max}`, `${name}=${v}`),
  );
  return v;
}
