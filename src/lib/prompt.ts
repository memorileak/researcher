import {assert, attemptSync, Trace} from "unhappy";
import {Config} from "../struct/Config.js";
import {Finding} from "../struct/Finding.js";
import type {QueueItem} from "../struct/QueueItem.js";
import type {SearchResult} from "../struct/SearchResult.js";
import {asRecord, isStringArray} from "./parse.js";

export type SummaryPromptInput = {
  item: QueueItem;
  results: SearchResult[];
  explored: string[];
  config: Config;
};

export function buildSummaryPrompt(input: SummaryPromptInput): string {
  const {item, results, explored, config} = input;
  const sections = [
    "You are a research assistant exploring a topic breadth-first.",
    parentSection(item),
    `Current query: ${item.query}`,
    `Search results:\n${renderResults(results)}`,
    `Already explored queries (do not recommend duplicates or near-duplicates):\n${renderExplored(explored)}`,
    instructions(config),
  ];
  return sections.filter((s) => s !== "").join("\n\n");
}

export type ParsedSummary = {
  summary: string;
  background: string;
  recommendedQueries: string[];
};

export function parseSummaryResponse(
  text: string,
  enrich: boolean,
): ParsedSummary {
  const fmsg = (...m: (string | Trace)[]) =>
    `[parseSummaryResponse] ${m.join("; ")}`;
  const trc = Trace.new();
  trc.push("text", text);

  const raw: unknown = attemptSync(fmsg("Parse JSON", trc), () =>
    JSON.parse(stripFence(text)),
  );
  const rec = asRecord(raw, fmsg, trc);
  const {summary, background, recommendedQueries} = rec;
  assert(
    typeof summary === "string" && summary.trim() !== "",
    fmsg("Invalid summary", trc),
  );
  assert(
    isStringArray(recommendedQueries),
    fmsg("Invalid recommendedQueries", trc),
  );
  assert(
    !enrich || typeof background === "string",
    fmsg("Invalid background", trc),
  );
  return {
    summary: summary.trim(),
    background: typeof background === "string" ? background.trim() : "",
    recommendedQueries: recommendedQueries
      .map((q) => q.trim())
      .filter((q) => q !== ""),
  };
}

export function toFinding(
  item: QueueItem,
  results: SearchResult[],
  parsed: ParsedSummary,
): Finding {
  return Finding.parse({
    query: item.query,
    parentQuery: item.parentQuery,
    summary: parsed.summary,
    background: parsed.background,
    results,
    recommendedQueries: parsed.recommendedQueries,
  });
}

function parentSection(item: QueueItem): string {
  const hasParent = (item.parentQuery ?? "") !== "";
  if (!hasParent) {
    return "This is a top-level query; it has no parent.";
  }
  return [
    "This query was derived from a parent query.",
    `Parent query: ${item.parentQuery}`,
    `Parent summary:\n${item.parentSummary}`,
  ].join("\n");
}

function renderResults(results: SearchResult[]): string {
  if (results.length === 0) {
    return "(no results)";
  }
  return results
    .map((r, i) => `${i + 1}. ${r.title}\n   URL: ${r.url}${renderSnippets(r)}`)
    .join("\n\n");
}

function renderSnippets(r: SearchResult): string {
  return (r.snippets ?? []).map((s) => `\n   ---\n${s}`).join("");
}

function renderExplored(explored: string[]): string {
  if (explored.length === 0) {
    return "(none)";
  }
  return explored.map((q) => `- ${q}`).join("\n");
}

function instructions(config: Config): string {
  const enrich = config.enrich === true;
  const shape = enrich
    ? '{"summary": string, "background": string, "recommendedQueries": string[]}'
    : '{"summary": string, "recommendedQueries": string[]}';
  return [
    "Summarize the current query using the search results, in the context of the parent query and summary if any.",
    `Then recommend up to ${config.maxRecommendedQueries} new sub-queries worth exploring next.`,
    "Respond with JSON only, no prose and no code fence, in exactly this shape:",
    shape,
    `The summary must be at most ${config.maxSummaryWords} words and use only the search results.`,
    ...(enrich ? backgroundRules(config) : []),
    `recommendedQueries must contain at most ${config.maxRecommendedQueries} items.`,
  ].join("\n");
}

function backgroundRules(config: Config): string[] {
  return [
    `The background must be at most ${config.maxBackgroundWords} words. Use your general knowledge only for context the search results lack (definitions, concepts the pages assume). It must not restate or contradict the results; if they conflict, the results win. Use an empty string if there is nothing useful to add.`,
    "recommendedQueries may draw on both the results and your knowledge.",
  ];
}

function stripFence(text: string): string {
  const m = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/.exec(text);
  return m?.[1] ?? text;
}

export const BACKGROUND_LABEL = "Background (model knowledge, not sourced):";

export function findingToItem(finding: Finding): string {
  const head = `### ${finding.query}\n${finding.summary}`;
  const background = finding.background ?? "";
  if (background === "") {
    return head;
  }
  return `${head}\n\n${BACKGROUND_LABEL}\n${background}`;
}

export function buildFinalReportPrompt(
  items: string[],
  maxWords: number,
): string {
  return [
    "You are writing a research report from research notes.",
    `Research notes:\n\n${items.join("\n\n")}`,
    [
      "Write a single coherent Markdown research report that combines the notes above.",
      `The report must be at most ${maxWords} words.`,
      "Use headings, merge overlapping points and keep the key facts.",
      ...backgroundReportRules(),
      "Do not invent URLs or facts. Do not include a Sources section; it is appended separately.",
      "Respond with the Markdown report only.",
    ].join("\n"),
  ].join("\n\n");
}

export function buildPartialReportPrompt(
  items: string[],
  maxWords: number,
): string {
  return [
    "You are condensing research notes as one part of a larger report.",
    `Research notes:\n\n${items.join("\n\n")}`,
    [
      "Condense the notes above into Markdown, keeping the key facts and the headings.",
      `The result must be at most ${maxWords} words.`,
      ...backgroundReportRules(),
      "Do not invent URLs or facts. Do not include a Sources section.",
      "Respond with the Markdown only.",
    ].join("\n"),
  ].join("\n\n");
}

function backgroundReportRules(): string[] {
  return [
    `Notes may contain passages introduced by "${BACKGROUND_LABEL}". Keep that content separate from sourced content: place it only in passages inside the relevant sections, each introduced by exactly "${BACKGROUND_LABEL}", never merge it into sourced statements and never cite a source for it.`,
  ];
}
