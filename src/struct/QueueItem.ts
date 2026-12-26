import {z} from "zod";
import {nonBlank} from "../lib/zod-common.js";

export const QueueItem = z.object({
  query: nonBlank,
  parentQuery: z.string(),
  parentSummary: z.string(),
  rootQuery: nonBlank,
  decomposed: z.boolean(),
  splitFrom: z.string(),
});
export type QueueItem = z.infer<typeof QueueItem>;
