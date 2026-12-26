import {parseArgs} from "node:util";
import {assert, attemptSync, tracer} from "unhappy";
import type {FnTraceAt} from "unhappy";
import {z} from "zod";
import {isStringArray} from "../lib/parse.js";
import {nonBlank} from "../lib/zod-common.js";
import {parseWith} from "../lib/zod-parse.js";

export const USAGE = `Usage:
  researcher new --query <q> [--query <q> ...] [--slug <slug>] [options]
  researcher resume <slug> [options]

Options:
  --search-top-k <n>             (default 20, 1-50) max number of pages Brave returns per query
  --max-context-tokens <n>       (default 32768, 1024-32768) max total tokens of page text Brave returns per query
  --max-summary-words <n>        (default 700) target length of each query's summary (prompt instruction)
  --max-recommended-queries <n>  (default 5) max sub-queries the LLM suggests per round
  --max-final-report-words <n>   (default 4500) target length of the final report body, the Sources section is added on top
  --max-background-words <n>     (default 200) target length of each background (only with enrich)
  --breadth-first                (new only, default depth-first) explore queries in FIFO order; a run keeps its order on resume
  --enrich | --no-enrich         (default on) let the LLM add background from its own knowledge 
  --decompose | --no-decompose   (default on) split each compound query into sub-queries (reviewed by you) before searching
  --max-sub-queries <n>          (default 10) max sub-queries the LLM proposes per compound query (prompt instruction)

Environment (see README.md for details and sizing rules):
  BRAVE_API_KEY, LLM_API_KEY, LLM_MODEL, LLM_CONTEXT_TOKENS   (required)
  LLM_PROVIDER (openai|openrouter|anthropic|ghcp), LLM_API_STYLE (chat|responses),
  LLM_BASE_URL, LLM_MAX_OUTPUT_TOKENS, LLM_EXTRA_HEADERS      (optional)
  Review prompt answers: done (use the edited list), stop (no further queries from this one),
  end (skip the queue, write the report now)
  Fit: max-context-tokens + 1.5*max-summary-words + 1000 <= LLM_CONTEXT_TOKENS`;

const FLAG_TO_CONFIG_KEY: Record<string, string> = {
  "search-top-k": "searchTopK",
  "max-context-tokens": "maxContextTokens",
  "max-summary-words": "maxSummaryWords",
  "max-recommended-queries": "maxRecommendedQueries",
  "max-final-report-words": "maxFinalReportWords",
  "max-background-words": "maxBackgroundWords",
  "max-sub-queries": "maxSubQueries",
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
  "max-sub-queries": {type: "string"},
  "decompose": {type: "boolean"},
  "no-decompose": {type: "boolean"},
  "enrich": {type: "boolean"},
  "no-enrich": {type: "boolean"},
  "breadth-first": {type: "boolean"},
} as const;

export const Overrides = z.record(
  z.string(),
  z.union([z.number(), z.boolean()]),
);
export type Overrides = z.infer<typeof Overrides>;

export const Command = z.object({
  kind: z.enum(["new", "resume"]),
  queries: z.array(nonBlank),
  slug: z.string(),
  overrides: Overrides,
});
export type Command = z.infer<typeof Command>;

type Values = {query?: string[] | undefined; slug?: string | undefined};

export function parseCommand(argv: unknown): Command {
  const {at, note} = tracer("parseCommand", {argv});
  assert(at("Check argv"), isStringArray(argv), "argv is not a string array");

  const {values, positionals} = attemptSync(at("Parse args"), () =>
    parseArgs({args: argv, options: OPTIONS, allowPositionals: true}),
  );
  const [kind, ...rest] = positionals;
  note({kind});
  assert(
    at("Check enrich flags"),
    isNotBothSet(values.enrich, values["no-enrich"]),
    "--enrich and --no-enrich conflict",
  );
  assert(
    at("Check decompose flags"),
    isNotBothSet(values.decompose, values["no-decompose"]),
    "--decompose and --no-decompose conflict",
  );
  const overrides = toOverrides(values);
  assertNumeric(overrides, at);

  if (kind === "new") {
    return parseNew(values, rest, overrides, at);
  }
  if (kind === "resume") {
    return parseResume(values, rest, overrides, at);
  }
  assert(
    at("Check subcommand"),
    false,
    "Expected subcommand 'new' or 'resume'",
  );
}

function isNotBothSet(a: unknown, b: unknown): boolean {
  return !(a === true && b === true);
}

function parseNew(
  values: Values,
  rest: string[],
  overrides: Overrides,
  at: FnTraceAt,
): Command {
  const queries = (values.query ?? []).map((q) => q.trim());
  assert(
    at("Check arguments"),
    rest.length === 0,
    "Unexpected arguments for new",
  );
  assert(
    at("Check queries"),
    queries.length > 0,
    "At least one --query is required",
  );
  assert(
    at("Check queries"),
    queries.every((q) => q !== ""),
    "--query must not be blank",
  );
  const raw = {kind: "new", queries, slug: values.slug ?? "", overrides};
  return parseWith(at("Build command"), Command, raw);
}

function parseResume(
  values: Values,
  rest: string[],
  overrides: Overrides,
  at: FnTraceAt,
): Command {
  assert(
    at("Check arguments"),
    rest.length === 1,
    "resume takes exactly one <slug>",
  );
  assert(
    at("Check --query"),
    values.query === undefined,
    "--query is not valid for resume",
  );
  assert(
    at("Check --slug"),
    values.slug === undefined,
    "--slug is not valid for resume",
  );
  assert(
    at("Check --breadth-first"),
    overrides["breadthFirst"] === undefined,
    "--breadth-first is not valid for resume; the order is fixed",
  );
  const raw = {kind: "resume", queries: [], slug: rest[0] ?? "", overrides};
  return parseWith(at("Build command"), Command, raw);
}

function assertNumeric(overrides: Overrides, at: FnTraceAt): void {
  for (const [key, value] of Object.entries(overrides)) {
    const isBadNumber = typeof value === "number" && !Number.isFinite(value);
    assert(at(`Check ${key}`), !isBadNumber, `${key} must be a number`);
  }
}

function toOverrides(values: Record<string, unknown>): Overrides {
  const out: Overrides = {};
  if (values["enrich"] === true) {
    out["enrich"] = true;
  }
  if (values["no-enrich"] === true) {
    out["enrich"] = false;
  }
  if (values["decompose"] === true) {
    out["decompose"] = true;
  }
  if (values["no-decompose"] === true) {
    out["decompose"] = false;
  }
  if (values["breadth-first"] === true) {
    out["breadthFirst"] = true;
  }
  for (const [flag, key] of Object.entries(FLAG_TO_CONFIG_KEY)) {
    const v = values[flag];
    if (typeof v === "string") {
      out[key] = Number(v);
    }
  }
  return out;
}
