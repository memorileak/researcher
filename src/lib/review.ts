import type {AskFn} from "../struct/Shared.js";

export const PREVIEW_SUMMARY_WORDS = 100;

export type ReviewView = {
  file: string;
  query: string;
  summary: string;
  background: string;
  recommended: string[];
  explored: string[];
};

export function renderReviewFile(view: ReviewView): string {
  // const summary = truncateWords(view.summary, PREVIEW_SUMMARY_WORDS);
  const summary = view.summary;
  const background = view.background;
  const lines = [
    `# Current query: ${oneLine(view.query)}`,
    "#",
    "# Summary:",
    ...summary.split(/\r?\n/).map(commentLine),
    "#",
    "# Background:",
    ...background.split(/\r?\n/).map(commentLine),
    "#",
    "# The following are the recommended queries to explore further:",
    ...view.recommended.map((q, i) => `# ${i + 1}. ${oneLine(q)}`),
    "#",
    "# Already explored queries:",
    ...view.explored.map((q) => `# - ${oneLine(q)}`),
    "#",
    "# Edit the list below. One query per line.",
    "# Lines starting with '#' are ignored.",
    "# An empty list adds no new queries; queued queries are still explored.",
    ...view.recommended.map(oneLine),
  ];
  return lines.join("\n") + "\n";
}

export type SubQueryReviewView = {
  file: string;
  compound: string;
  root: string;
  subQueries: string[];
  explored: string[];
};

export function renderSubQueryReviewFile(view: SubQueryReviewView): string {
  const original =
    view.root === view.compound
      ? []
      : [`# Original question: ${oneLine(view.root)}`, "#"];
  const lines = [
    `# Compound query: ${oneLine(view.compound)}`,
    "#",
    ...original,
    "# The query was split into the following sub-queries, one per distinct value or aspect:",
    ...view.subQueries.map((q, i) => `# ${i + 1}. ${oneLine(q)}`),
    "#",
    "# Already explored queries:",
    ...view.explored.map((q) => `# - ${oneLine(q)}`),
    "#",
    "# Edit the list below. One query per line. Lines starting with '#' are ignored.",
    "# An empty list adds nothing; queued queries are still explored.",
    ...view.subQueries.map(oneLine),
  ];
  return lines.join("\n") + "\n";
}

export function subQueryReviewMessage(view: SubQueryReviewView): string {
  const numbered = view.subQueries.map((q, i) => `${i + 1}. ${q}`);
  return [
    `Compound query: ${oneLine(view.compound)}`,
    "",
    "It was split into the following sub-queries:",
    ...(numbered.length > 0 ? numbered : ["(none)"]),
    "",
    `Please edit them as needed in the file \`${view.file}\` and save it.`,
    "Each sub-query should be provided in a new line.",
    "Lines starting with `#` will be ignored.",
    "",
    "Once you are done, please type 'done' here to research the sub-queries.",
    "Or type 'stop' to drop this query without searching it (queued queries are still explored),",
    "or 'end' to skip all queued queries and write the final report now.",
  ].join("\n");
}

export function parseReviewFile(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(isQueryLine);
}

export function reviewMessage(view: ReviewView): string {
  const numbered = view.recommended.map((q, i) => `${i + 1}. ${q}`);
  return [
    `Current query: ${oneLine(view.query)}`,
    "",
    "Summary:",
    truncateWords(view.summary, PREVIEW_SUMMARY_WORDS),
    "",
    "Background:",
    truncateWords(view.background, PREVIEW_SUMMARY_WORDS),
    "",
    "The following are the recommended queries to explore further:",
    ...(numbered.length > 0 ? numbered : ["(none)"]),
    "",
    `Please edit them as needed in the file \`${view.file}\` and save it.`,
    "Each next query should be provided in a new line.",
    "Lines starting with `#` will be ignored.",
    "",
    "Once you are done, please type 'done' here to continue the research process.",
    "Or type 'stop' to go no further on this route (queued queries are still explored),",
    "or 'end' to skip all queued queries and write the final report now.",
  ].join("\n");
}

export function truncateWords(text: string, maxWords: number): string {
  const words = [...text.trim().matchAll(/\S+/g)];
  if (words.length <= maxWords) {
    return text.trim();
  }
  const last = words[maxWords - 1];
  const end = (last?.index ?? 0) + (last?.[0].length ?? 0);
  return `${text.trim().slice(0, end)} …`;
}

export type ReviewCommand = "done" | "stop" | "end";

export function parseReviewCommand(answer: string): ReviewCommand | undefined {
  const word = answer.trim().toLowerCase();
  if (word === "done" || word === "stop" || word === "end") {
    return word;
  }
  return undefined;
}

export async function waitForReview(
  ask: AskFn,
  message: string,
): Promise<ReviewCommand> {
  let answer = await ask(message);
  let command = parseReviewCommand(answer);
  while (command === undefined) {
    answer = await ask(
      "Please type 'done' (use the edited list), 'stop' (no further queries from this one) or 'end' (skip the queue and write the report).",
    );
    command = parseReviewCommand(answer);
  }
  return command;
}

function isQueryLine(line: string): boolean {
  return line !== "" && !line.startsWith("#");
}

function commentLine(line: string): string {
  return line.trim() === "" ? "#" : `# ${line}`;
}

function oneLine(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}
