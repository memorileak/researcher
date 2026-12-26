import {z} from "zod";

function posInt(dflt: number, min = 1, max = Number.MAX_SAFE_INTEGER) {
  return z.number().int().min(min).max(max).default(dflt);
}

export const Config = z.object({
  searchTopK: posInt(20, 1, 50),
  maxContextTokens: posInt(32768, 1024, 32768),
  maxSummaryWords: posInt(700),
  maxRecommendedQueries: posInt(5),
  maxFinalReportWords: posInt(4500),
  maxBackgroundWords: posInt(200),
  enrich: z.boolean().default(true),
  breadthFirst: z.boolean().default(false),
  maxSubQueries: posInt(10),
  decompose: z.boolean().default(true),
});
export type Config = z.infer<typeof Config>;
