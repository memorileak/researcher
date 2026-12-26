import {assert, tracer} from "unhappy";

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
  const {at, note} = tracer("inputBudget", {
    contextTokens,
    maxFinalReportWords,
  });

  const budget =
    contextTokens - wordsToTokens(maxFinalReportWords) - PROMPT_OVERHEAD_TOKENS;
  note({budget});
  assert(
    at("Check budget"),
    budget > 0,
    "LLM_CONTEXT_TOKENS too small for the report",
  );
  return budget;
}

export function assertSearchFits(
  contextTokens: number,
  maxContextTokens: number,
  maxSummaryWords: number,
): void {
  const {at, note} = tracer("assertSearchFits", {
    contextTokens,
    maxContextTokens,
    maxSummaryWords,
  });
  const needed =
    maxContextTokens + wordsToTokens(maxSummaryWords) + PROMPT_OVERHEAD_TOKENS;
  note({needed});
  assert(
    at("Check search fits"),
    needed <= contextTokens,
    "LLM_CONTEXT_TOKENS too small for the search context",
  );
}
