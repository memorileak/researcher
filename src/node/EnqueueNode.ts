import {assert, attempt, tracer} from "unhappy";
import {Node} from "../lib/pocketflow.js";
import {needBaseDir, needState} from "../lib/shared.js";
import {saveState} from "../lib/store.js";
import type {QueueItem} from "../struct/QueueItem.js";
import {markExplored} from "../struct/ResearchState.js";
import type {Shared} from "../struct/Shared.js";

export class EnqueueNode extends Node<Shared> {
  async post(shared: Shared): Promise<string> {
    const {at, note} = tracer("EnqueueNode.post");
    const state = needState(shared);
    const pending = state.pendingReview;
    assert(at("Check pending"), pending !== null, "No pending review");
    assert(
      at("Check review command"),
      shared.reviewCommand !== "",
      "No next queries; review did not run",
    );
    const {item, finding} = pending;
    const queue = state.queue;
    if (shared.reviewCommand === "end") {
      queue.length = 0;
    }
    note({parent: item.query});

    const added = shared.nextQueries.map((q) =>
      toQueueItem(q, item, finding.summary),
    );
    if (state.config.breadthFirst) {
      queue.push(...added);
    } else {
      queue.unshift(...added);
    }
    markExplored(state, shared.nextQueries);
    const isStopping = queue.length === 0;
    state.pendingReview = null;
    state.status = isStopping ? "reporting" : "running";
    await attempt(at("Save state"), () =>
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
  return {
    query,
    parentQuery: parent.query,
    parentSummary,
    rootQuery: parent.rootQuery,
    decomposed: false,
    splitFrom: "",
  };
}
