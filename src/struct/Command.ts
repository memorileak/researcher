import {parseArgs} from "node:util";
import {assert, attemptSync, Trace} from "unhappy";
import {isStringArray} from "../lib/parse.js";

export const USAGE = `Usage:
  researcher new --query <q> [--query <q> ...] [--slug <slug>] [options]
  researcher resume <slug> [options]

Options:
  --search-top-k <n>             (default 10, 1-50)
  --max-context-tokens <n>       (default 16384, 1024-32768)
  --max-summary-words <n>        (default 500)
  --max-recommended-queries <n>  (default 5)
  --max-final-report-words <n>   (default 5000)
  --max-background-words <n>     (default 200)
  --enrich | --no-enrich         add model-knowledge background (default on)`;

const FLAG_TO_CONFIG_KEY: Record<string, string> = {
  "search-top-k": "searchTopK",
  "max-context-tokens": "maxContextTokens",
  "max-summary-words": "maxSummaryWords",
  "max-recommended-queries": "maxRecommendedQueries",
  "max-final-report-words": "maxFinalReportWords",
  "max-background-words": "maxBackgroundWords",
};

const OPTIONS = {
  "query": {type: "string", multiple: true},
  "slug": {type: "string"},
  "search-top-k": {type: "string"},
  "max-context-tokens": {type: "string"},
  "max-summary-words": {type: "string"},
  "max-recommended-queries": {type: "string"},
  "max-final-report-words": {type: "string"},
  "max-background-words": {type: "string"},
  "enrich": {type: "boolean"},
  "no-enrich": {type: "boolean"},
} as const;

export type Overrides = Record<string, number | boolean>;

export class Command {
  kind: "new" | "resume" | undefined;
  queries: string[] | undefined;
  slug: string | undefined;
  overrides: Overrides | undefined;

  static new(): Command {
    const o = new Command();
    o.kind = undefined;
    o.queries = undefined;
    o.slug = undefined;
    o.overrides = undefined;
    return o;
  }

  static parse(raw: unknown): Command {
    const fmsg = (...m: (string | Trace)[]) =>
      `[Command.parse] ${m.join("; ")}`;
    const trc = Trace.new();
    trc.push("argv", raw);
    assert(isStringArray(raw), fmsg("argv is not a string array", trc));

    const {values, positionals} = attemptSync(fmsg("Parse args", trc), () =>
      parseArgs({args: raw, options: OPTIONS, allowPositionals: true}),
    );
    const [kind, ...rest] = positionals;
    assert(
      !(values.enrich === true && values["no-enrich"] === true),
      fmsg("--enrich and --no-enrich conflict", trc),
    );
    const overrides = toOverrides(values);

    if (kind === "new") return parseNew(values, rest, overrides, fmsg, trc);
    if (kind === "resume")
      return parseResume(values, rest, overrides, fmsg, trc);
    assert(false, fmsg("Expected subcommand 'new' or 'resume'", trc));
  }
}

type Values = {query?: string[] | undefined; slug?: string | undefined};
type Fmsg = (...m: (string | Trace)[]) => string;

function parseNew(
  values: Values,
  rest: string[],
  overrides: Overrides,
  fmsg: Fmsg,
  trc: Trace,
): Command {
  const queries = (values.query ?? []).map((q) => q.trim());
  assert(rest.length === 0, fmsg("Unexpected arguments for new", trc));
  assert(queries.length > 0, fmsg("At least one --query is required", trc));
  assert(
    queries.every((q) => q !== ""),
    fmsg("--query must not be blank", trc),
  );

  const o = Command.new();
  o.kind = "new";
  o.queries = queries;
  o.slug = values.slug;
  o.overrides = overrides;
  return o;
}

function parseResume(
  values: Values,
  rest: string[],
  overrides: Overrides,
  fmsg: Fmsg,
  trc: Trace,
): Command {
  assert(rest.length === 1, fmsg("resume takes exactly one <slug>", trc));
  assert(
    values.query === undefined,
    fmsg("--query is not valid for resume", trc),
  );
  assert(
    values.slug === undefined,
    fmsg("--slug is not valid for resume", trc),
  );

  const o = Command.new();
  o.kind = "resume";
  o.queries = [];
  o.slug = rest[0];
  o.overrides = overrides;
  return o;
}

function toOverrides(values: Record<string, unknown>): Overrides {
  const out: Overrides = {};
  if (values["enrich"] === true) out["enrich"] = true;
  if (values["no-enrich"] === true) out["enrich"] = false;
  for (const [flag, key] of Object.entries(FLAG_TO_CONFIG_KEY)) {
    const v = values[flag];
    if (typeof v === "string") out[key] = Number(v);
  }
  return out;
}
