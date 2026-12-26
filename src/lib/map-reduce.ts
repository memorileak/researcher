import {assert, attempt, tracer} from "unhappy";
import type {ChatFn} from "./llm.js";
import {
  buildFinalReportPrompt,
  buildPartialReportPrompt,
  type ReportItem,
} from "./prompt.js";
import {estimateTokens} from "./tokens.js";

export type ReduceInput = {
  questions: string[];
  items: ReportItem[];
  budget: number;
  maxWords: number;
  chat: ChatFn;
};

export async function reduceToReport(input: ReduceInput): Promise<string> {
  const {items, budget, maxWords, chat} = input;
  const {at, note} = tracer("reduceToReport", {
    items: items.length,
    budget,
    maxWords,
  });
  assert(at("Check items"), items.length > 0, "Nothing to report");

  const size = totalTokens(items);
  note({size});
  if (size <= budget) {
    return attempt(at("Final call"), () =>
      chat([
        {
          role: "user",
          content: buildFinalReportPrompt({
            questions: input.questions,
            items,
            maxWords,
          }),
        },
      ]),
    );
  }

  const partials = await mapBatches(input);
  const shrunk = totalTokens(partials);
  note({shrunk});
  assert(
    at("Check shrink"),
    shrunk < size,
    "Map round did not shrink the notes",
  );
  return reduceToReport({...input, items: partials});
}

export function batchByBudget(
  items: ReportItem[],
  budget: number,
): ReportItem[][] {
  const {at} = tracer("batchByBudget", {items: items.length, budget});
  const batches: ReportItem[][] = [];
  let current: ReportItem[] = [];
  let used = 0;

  for (const [i, item] of items.entries()) {
    const tokens = estimateTokens(item.text);
    assert(
      at(`Check item ${i}`),
      tokens <= budget,
      `Item exceeds budget: index=${i} tokens=${tokens}`,
    );
    if (used + tokens > budget) {
      batches.push(current);
      current = [];
      used = 0;
    }
    current.push(item);
    used += tokens;
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}

async function mapBatches(input: ReduceInput): Promise<ReportItem[]> {
  const {at} = tracer("mapBatches", {
    items: input.items.length,
    budget: input.budget,
  });
  const batches = batchByBudget(input.items, input.budget);
  const partials: ReportItem[] = [];

  for (const [i, batch] of batches.entries()) {
    const prompt = buildPartialReportPrompt({
      questions: input.questions,
      items: batch,
      maxWords: input.maxWords,
    });
    const partial = await attempt(at(`Map batch ${i}`), () =>
      input.chat([{role: "user", content: prompt}]),
    );
    partials.push({root: "", text: partial});
  }
  return partials;
}

function totalTokens(items: ReportItem[]): number {
  return items.reduce((sum, item) => sum + estimateTokens(item.text), 0);
}
