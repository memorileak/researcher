import {assert, Trace} from "unhappy";

export const TOKENS_PER_WORD = 1.5;
export const PROMPT_OVERHEAD_TOKENS = 1000;

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (trimmed === "") {
    return 0;
  }
  return trimmed.split(/\s+/).length;
}

export function estimateTokens(text: string): number {
  return wordsToTokens(countWords(text));
}

export function wordsToTokens(words: number): number {
  return Math.ceil(words * TOKENS_PER_WORD);
}

export function inputBudget(
  contextTokens: number,
  maxFinalReportWords: number,
): number {
  const fmsg = (...m: (string | Trace)[]) => `[inputBudget] ${m.join("; ")}`;
  const trc = Trace.new();
  trc.pushEntries({contextTokens, maxFinalReportWords});

  const budget =
    contextTokens - wordsToTokens(maxFinalReportWords) - PROMPT_OVERHEAD_TOKENS;
  trc.push("budget", budget);
  assert(budget > 0, fmsg("LLM_CONTEXT_TOKENS too small for the report", trc));
  return budget;
}

export function assertSearchFits(
  contextTokens: number,
  maxContextTokens: number,
  maxSummaryWords: number,
): void {
  const fmsg = (...m: (string | Trace)[]) =>
    `[assertSearchFits] ${m.join("; ")}`;
  const trc = Trace.new();
  const needed =
    maxContextTokens + wordsToTokens(maxSummaryWords) + PROMPT_OVERHEAD_TOKENS;
  trc.pushEntries({contextTokens, maxContextTokens, maxSummaryWords, needed});
  assert(
    needed <= contextTokens,
    fmsg("LLM_CONTEXT_TOKENS too small for the search context", trc),
  );
}
