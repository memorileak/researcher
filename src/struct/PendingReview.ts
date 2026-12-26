import {z} from "zod";
import {Finding} from "./Finding.js";
import {QueueItem} from "./QueueItem.js";

export const PendingReview = z.object({
  item: QueueItem,
  finding: Finding,
});
export type PendingReview = z.infer<typeof PendingReview>;
