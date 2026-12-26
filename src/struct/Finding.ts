import {z} from "zod";
import {nonBlank} from "../lib/zod-common.js";
import {SearchResult} from "./SearchResult.js";

export const Finding = z.object({
  query: nonBlank,
  parentQuery: z.string(),
  rootQuery: nonBlank,
  summary: z.string(),
  background: z.string(),
  results: z.array(SearchResult),
  recommendedQueries: z.array(z.string()),
});
export type Finding = z.infer<typeof Finding>;
