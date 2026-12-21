import {Flow} from "../lib/pocketflow.js";
import type {Command} from "../struct/Command.js";
import type {Shared} from "../struct/Shared.js";
import {DecomposeNode} from "../node/DecomposeNode.js";
import {EndNode} from "../node/EndNode.js";
import {EnqueueNode} from "../node/EnqueueNode.js";
import {EnqueueSubQueriesNode} from "../node/EnqueueSubQueriesNode.js";
import {InitNode} from "../node/InitNode.js";
import {PickQueryNode} from "../node/PickQueryNode.js";
import {ReportNode} from "../node/ReportNode.js";
import {ReviewQueriesNode} from "../node/ReviewQueriesNode.js";
import {ReviewSubQueriesNode} from "../node/ReviewSubQueriesNode.js";
import {SearchNode} from "../node/SearchNode.js";
import {SummarizeNode} from "../node/SummarizeNode.js";

export function buildResearchFlow(command: Command): Flow<Shared> {
  const init = new InitNode(command);
  const pick = new PickQueryNode();
  const decompose = new DecomposeNode();
  const search = new SearchNode();
  const summarize = new SummarizeNode();
  const review = new ReviewQueriesNode();
  const enqueue = new EnqueueNode();
  const reviewSplit = new ReviewSubQueriesNode();
  const enqueueSplit = new EnqueueSubQueriesNode();
  const report = new ReportNode();
  const end = new EndNode();

  init.on("pick", pick);
  init.on("review", review);
  init.on("review-split", reviewSplit);
  init.on("finish", report);
  init.on("exit", end);

  pick.next(decompose);
  decompose.on("search", search);
  decompose.on("split", reviewSplit);
  search.next(summarize).next(review).next(enqueue);
  reviewSplit.next(enqueueSplit);
  enqueueSplit.on("continue", pick);
  enqueueSplit.on("finish", report);
  enqueue.on("continue", pick);
  enqueue.on("finish", report);
  report.next(end);

  return new Flow<Shared>(init);
}
