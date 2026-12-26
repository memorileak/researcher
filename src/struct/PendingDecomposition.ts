import {z} from "zod";
import {QueueItem} from "./QueueItem.js";

export const PendingDecomposition = z.object({
  item: QueueItem,
  subQueries: z.array(z.string()),
});
export type PendingDecomposition = z.infer<typeof PendingDecomposition>;
