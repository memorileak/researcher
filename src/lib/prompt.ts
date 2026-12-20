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

export type ParsedSummary = {summary: string; recommendedQueries: string[]};

export function parseSummaryResponse(text: string): ParsedSummary {
  const fmsg = (...m: (string | Trace)[]) =>
    `[parseSummaryResponse] ${m.join("; ")}`;
  const trc = Trace.new();
  trc.push("text", text);

  const raw: unknown = attemptSync(fmsg("Parse JSON", trc), () =>
    JSON.parse(stripFence(text)),
  );
  const rec = asRecord(raw, fmsg, trc);
  const {summary, recommendedQueries} = rec;
  assert(
    typeof summary === "string" && summary.trim() !== "",
    fmsg("Invalid summary", trc),
  );
  assert(
    isStringArray(recommendedQueries),
    fmsg("Invalid recommendedQueries", trc),
  );
  return {
    summary: summary.trim(),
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
    results,
    recommendedQueries: parsed.recommendedQueries,
  });
}

function parentSection(item: QueueItem): string {
  const hasParent = (item.parentQuery ?? "") !== "";
  if (!hasParent) return "This is a top-level query; it has no parent.";
  return [
    "This query was derived from a parent query.",
    `Parent query: ${item.parentQuery}`,
    `Parent summary:\n${item.parentSummary}`,
  ].join("\n");
}

function renderResults(results: SearchResult[]): string {
  if (results.length === 0) return "(no results)";
  return results
    .map((r, i) => `${i + 1}. ${r.title}\n   URL: ${r.url}${renderSnippets(r)}`)
    .join("\n\n");
}

function renderSnippets(r: SearchResult): string {
  return (r.snippets ?? []).map((s) => `\n   ---\n${s}`).join("");
}

function renderExplored(explored: string[]): string {
  if (explored.length === 0) return "(none)";
  return explored.map((q) => `- ${q}`).join("\n");
}

function instructions(config: Config): string {
  return [
    "Summarize the current query using the search results, in the context of the parent query and summary if any.",
    `Then recommend up to ${config.maxRecommendedQueries} new sub-queries worth exploring next.`,
    "Respond with JSON only, no prose and no code fence, in exactly this shape:",
    '{"summary": string, "recommendedQueries": string[]}',
    `The summary must be at most ${config.maxSummaryWords} words.`,
    `recommendedQueries must contain at most ${config.maxRecommendedQueries} items.`,
  ].join("\n");
}

function stripFence(text: string): string {
  const m = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/.exec(text);
  return m?.[1] ?? text;
}

export function findingToItem(finding: Finding): string {
  return `### ${finding.query}\n${finding.summary}`;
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
      "Do not invent URLs or facts. Do not include a Sources section.",
      "Respond with the Markdown only.",
    ].join("\n"),
  ].join("\n\n");
}
