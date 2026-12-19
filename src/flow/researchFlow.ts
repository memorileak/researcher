import {Flow} from "../lib/pocketflow.js";
import type {Command} from "../struct/Command.js";
import type {Shared} from "../struct/Shared.js";
import {EndNode} from "../nodes/EndNode.js";
import {EnqueueNode} from "../nodes/EnqueueNode.js";
import {InitNode} from "../nodes/InitNode.js";
import {PickQueryNode} from "../nodes/PickQueryNode.js";
import {ReportNode} from "../nodes/ReportNode.js";
import {ReviewQueriesNode} from "../nodes/ReviewQueriesNode.js";
import {SearchNode} from "../nodes/SearchNode.js";
import {SummarizeNode} from "../nodes/SummarizeNode.js";

export function buildResearchFlow(command: Command): Flow<Shared> {
  const init = new InitNode(command);
  const pick = new PickQueryNode();
  const search = new SearchNode();
  const summarize = new SummarizeNode();
  const review = new ReviewQueriesNode();
  const enqueue = new EnqueueNode();
  const report = new ReportNode();
  const end = new EndNode();

  init.on("pick", pick);
  init.on("review", review);
  init.on("finish", report);
  init.on("exit", end);

  pick.next(search).next(summarize).next(review).next(enqueue);
  enqueue.on("continue", pick);
  enqueue.on("finish", report);
  report.next(end);

  return new Flow<Shared>(init);
}
