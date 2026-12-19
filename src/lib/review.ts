import type {AskFn} from "../struct/Shared.js";

export function renderReviewFile(
  recommended: string[],
  explored: string[],
): string {
  const lines = [
    "# The following are the recommended queries to explore further:",
    ...recommended.map((q, i) => `# ${i + 1}. ${oneLine(q)}`),
    "#",
    "# Already explored queries:",
    ...explored.map((q) => `# - ${oneLine(q)}`),
    "#",
    "# Edit the list below. One query per line.",
    "# Lines starting with '#' are ignored.",
    "# An empty list adds no new queries; queued queries are still explored.",
    ...recommended.map(oneLine),
  ];
  return lines.join("\n") + "\n";
}

export function parseReviewFile(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(isQueryLine);
}

export function reviewMessage(file: string, recommended: string[]): string {
  const numbered = recommended.map((q, i) => `${i + 1}. ${q}`);
  return [
    "The following are the recommended queries to explore further:",
    ...(numbered.length > 0 ? numbered : ["(none)"]),
    `Please edit them as needed in the file \`${file}\` and save it.`,
    "Each next query should be provided in a new line.",
    "Lines starting with `#` will be ignored.",
    "Once you are done, please type 'done' here to continue the research process.",
  ].join("\n");
}

export async function waitForDone(ask: AskFn, message: string): Promise<void> {
  let answer = await ask(message);
  while (answer.trim().toLowerCase() !== "done") {
    answer = await ask("Please type 'done' when you have saved the file.");
  }
}

function isQueryLine(line: string): boolean {
  return line !== "" && !line.startsWith("#");
}

function oneLine(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}
