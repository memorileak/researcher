import {assert, attempt, Trace} from "unhappy";
import type {ChatFn} from "./llm.js";
import {buildFinalReportPrompt, buildPartialReportPrompt} from "./prompt.js";
import {estimateTokens} from "./tokens.js";

export type ReduceInput = {
  items: string[];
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
      chat([{role: "user", content: buildFinalReportPrompt(items, maxWords)}]),
    );
  }

  const partials = await mapBatches(input, trc);
  const shrunk = totalTokens(partials);
  trc.push("shrunk", shrunk);
  assert(shrunk < size, fmsg("Map round did not shrink the notes", trc));
  return reduceToReport({...input, items: partials});
}

export function batchByBudget(items: string[], budget: number): string[][] {
  const fmsg = (...m: (string | Trace)[]) => `[batchByBudget] ${m.join("; ")}`;
  const batches: string[][] = [];
  let current: string[] = [];
  let used = 0;

  for (const [i, item] of items.entries()) {
    const tokens = estimateTokens(item);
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

async function mapBatches(input: ReduceInput, trc: Trace): Promise<string[]> {
  const fmsg = (...m: (string | Trace)[]) => `[mapBatches] ${m.join("; ")}`;
  const batches = batchByBudget(input.items, input.budget);
  const partials: string[] = [];

  for (const [i, batch] of batches.entries()) {
    const prompt = buildPartialReportPrompt(batch, input.maxWords);
    const partial = await attempt(fmsg(`Map batch ${i}`, trc), () =>
      input.chat([{role: "user", content: prompt}]),
    );
    partials.push(partial);
  }
  return partials;
}

function totalTokens(items: string[]): number {
  return items.reduce((sum, item) => sum + estimateTokens(item), 0);
}
