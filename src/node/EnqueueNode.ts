import {assert, attempt, Trace} from "unhappy";
import {Node} from "../lib/pocketflow.js";
import {
  needBaseDir,
  needExplored,
  needQueue,
  needState,
} from "../lib/shared.js";
import {saveState} from "../lib/store.js";
import {QueueItem} from "../struct/QueueItem.js";
import type {Shared} from "../struct/Shared.js";

export class EnqueueNode extends Node<Shared> {
  async post(shared: Shared): Promise<string> {
    const fmsg = (...m: (string | Trace)[]) =>
      `[EnqueueNode.post] ${m.join("; ")}`;
    const trc = Trace.new();
    const state = needState(shared);
    const pending = state.pendingReview;
    assert(pending?.item !== undefined, fmsg("No pending review", trc));
    assert(pending.finding !== undefined, fmsg("No pending finding", trc));
    assert(shared.nextQueries !== undefined, fmsg("No next queries", trc));
    const {item, finding} = pending;
    const queue = needQueue(state);
    if (shared.reviewCommand === "end") queue.length = 0;
    const explored = needExplored(state);
    trc.push("parent", item.query);

    for (const query of shared.nextQueries) {
      queue.push(toQueueItem(query, item.query, finding.summary));
      explored.add(query);
    }
    const isStopping = queue.length === 0;
    state.pendingReview = undefined;
    state.status = isStopping ? "reporting" : "running";
    await attempt(fmsg("Save state", trc), () =>
      saveState(needBaseDir(shared), state),
    );
    return isStopping ? "finish" : "continue";
  }
}

function toQueueItem(
  query: string,
  parentQuery: string | undefined,
  parentSummary: string | undefined,
): QueueItem {
  return QueueItem.parse({query, parentQuery, parentSummary});
}
