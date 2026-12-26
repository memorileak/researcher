import {z} from "zod";
import {nonBlank} from "../lib/zod-common.js";
import {Config} from "./Config.js";
import {Finding} from "./Finding.js";
import {PendingDecomposition} from "./PendingDecomposition.js";
import {PendingReview} from "./PendingReview.js";
import {QueueItem} from "./QueueItem.js";

export const STATE_VERSION = 5;

const ResearchStatus = z.enum(["running", "reporting", "done"]);
export type ResearchStatus = z.infer<typeof ResearchStatus>;

export const ResearchState = z
  .object({
    version: z.literal(STATE_VERSION, {
      error: "State file from an older version; start a new research",
    }),
    slug: nonBlank,
    config: Config.extend({breadthFirst: z.boolean()}),
    queue: z.array(QueueItem),
    explored: z.array(z.string()),
    findings: z.array(Finding),
    pendingReview: PendingReview.nullish().transform((v) => v ?? null),
    pendingDecomposition: PendingDecomposition.nullish().transform(
      (v) => v ?? null,
    ),
    status: ResearchStatus,
  })
  .refine(
    (s) => s.pendingReview === null || s.pendingDecomposition === null,
    "Both pendingReview and pendingDecomposition are set",
  );
export type ResearchState = z.output<typeof ResearchState>;

export function startState(
  slug: string,
  queries: string[],
  config: Config,
): ResearchState {
  return {
    version: STATE_VERSION,
    slug,
    config,
    queue: queries.map(toRootItem),
    explored: [...new Set(queries)],
    findings: [],
    pendingReview: null,
    pendingDecomposition: null,
    status: "running",
  };
}

export function markExplored(state: ResearchState, queries: string[]): void {
  for (const query of queries) {
    if (!state.explored.includes(query)) {
      state.explored.push(query);
    }
  }
}

function toRootItem(query: string): QueueItem {
  return {
    query,
    parentQuery: "",
    parentSummary: "",
    rootQuery: query,
    decomposed: false,
    splitFrom: "",
  };
}
