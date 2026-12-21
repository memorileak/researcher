import {assert, attempt, Trace} from "unhappy";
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
  const fmsg = (...m: (string | Trace)[]) => `[reduceToReport] ${m.join("; ")}`;
  const {items, budget, maxWords, chat} = input;
  const trc = Trace.new();
  trc.pushEntries({items: items.length, budget, maxWords});
  assert(items.length > 0, fmsg("Nothing to report", trc));

  const size = totalTokens(items);
  trc.push("size", size);
  if (size <= budget) {
    return attempt(fmsg("Final call", trc), () =>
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

  const partials = await mapBatches(input, trc);
  const shrunk = totalTokens(partials);
  trc.push("shrunk", shrunk);
  assert(shrunk < size, fmsg("Map round did not shrink the notes", trc));
  return reduceToReport({...input, items: partials});
}

export function batchByBudget(
  items: ReportItem[],
  budget: number,
): ReportItem[][] {
  const fmsg = (...m: (string | Trace)[]) => `[batchByBudget] ${m.join("; ")}`;
  const batches: ReportItem[][] = [];
  let current: ReportItem[] = [];
  let used = 0;

  for (const [i, item] of items.entries()) {
    const tokens = estimateTokens(item.text);
    assert(
      tokens <= budget,
      fmsg("Item exceeds budget", `index=${i}`, `tokens=${tokens}`),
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

async function mapBatches(
  input: ReduceInput,
  trc: Trace,
): Promise<ReportItem[]> {
  const fmsg = (...m: (string | Trace)[]) => `[mapBatches] ${m.join("; ")}`;
  const batches = batchByBudget(input.items, input.budget);
  const partials: ReportItem[] = [];

  for (const [i, batch] of batches.entries()) {
    const prompt = buildPartialReportPrompt({
      questions: input.questions,
      items: batch,
      maxWords: input.maxWords,
    });
    const partial = await attempt(fmsg(`Map batch ${i}`, trc), () =>
      input.chat([{role: "user", content: prompt}]),
    );
    partials.push({root: "", text: partial});
  }
  return partials;
}

function totalTokens(items: ReportItem[]): number {
  return items.reduce((sum, item) => sum + estimateTokens(item.text), 0);
}
