import {assert, attempt, Trace} from "unhappy";
import {Node} from "../lib/pocketflow.js";
import {needBaseDir, needState} from "../lib/shared.js";
import {saveState} from "../lib/store.js";
import {PendingReview} from "../struct/PendingReview.js";
import {QueueItem} from "../struct/QueueItem.js";
import type {Shared} from "../struct/Shared.js";

export class EnqueueNode extends Node<Shared> {
  async post(shared: Shared): Promise<string> {
    const fmsg = (...m: (string | Trace)[]) =>
      `[EnqueueNode.post] ${m.join("; ")}`;
    const trc = Trace.new();
    const state = needState(shared);
    const pending = state.pendingReview;
    assert(pending.isPending(), fmsg("No pending review", trc));
    assert(
      shared.reviewCommand !== "",
      fmsg("No next queries; review did not run", trc),
    );
    const {item, finding} = pending;
    const queue = state.queue;
    if (shared.reviewCommand === "end") {
      queue.length = 0;
    }
    const explored = state.explored;
    trc.push("parent", item.query);

    const added = shared.nextQueries.map((q) =>
      toQueueItem(q, item, finding.summary),
    );
    if (state.config.breadthFirst) {
      queue.push(...added);
    } else {
      queue.unshift(...added);
    }
    for (const query of shared.nextQueries) {
      explored.add(query);
    }
    const isStopping = queue.length === 0;
    state.pendingReview = PendingReview.new();
    state.status = isStopping ? "reporting" : "running";
    await attempt(fmsg("Save state", trc), () =>
      saveState(needBaseDir(shared), state),
    );
    return isStopping ? "finish" : "continue";
  }
}

function toQueueItem(
  query: string,
  parent: QueueItem,
  parentSummary: string,
): QueueItem {
  return QueueItem.parse({
    query,
    parentQuery: parent.query,
    parentSummary,
    rootQuery: parent.rootQuery,
    decomposed: false,
    splitFrom: "",
  });
}
