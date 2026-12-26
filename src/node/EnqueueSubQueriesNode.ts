import {assert, attempt, tracer} from "unhappy";
import {Node} from "../lib/pocketflow.js";
import {needBaseDir, needState} from "../lib/shared.js";
import {saveState} from "../lib/store.js";
import type {QueueItem} from "../struct/QueueItem.js";
import {markExplored} from "../struct/ResearchState.js";
import type {Shared} from "../struct/Shared.js";

export class EnqueueSubQueriesNode extends Node<Shared> {
  async post(shared: Shared): Promise<string> {
    const {at, note} = tracer("EnqueueSubQueriesNode.post");
    const state = needState(shared);
    const pending = state.pendingDecomposition;
    assert(at("Check pending"), pending !== null, "No pending decomposition");
    const compound = pending.item;
    assert(
      at("Check review command"),
      shared.reviewCommand !== "",
      "No next queries; review did not run",
    );
    note({compound: compound.query});
    const queue = state.queue;
    if (shared.reviewCommand === "end") {
      queue.length = 0;
    }

    const added = shared.nextQueries.map((q) => toSubQuery(q, compound));
    if (state.config.breadthFirst) {
      queue.push(...added);
    } else {
      queue.unshift(...added);
    }
    markExplored(state, shared.nextQueries);
    const isStopping = queue.length === 0;
    state.pendingDecomposition = null;
    state.status = isStopping ? "reporting" : "running";
    await attempt(at("Save state"), () =>
      saveState(needBaseDir(shared), state),
    );
    return isStopping ? "finish" : "continue";
  }
}

function toSubQuery(query: string, compound: QueueItem): QueueItem {
  return {
    query,
    parentQuery: compound.parentQuery,
    parentSummary: compound.parentSummary,
    rootQuery: compound.rootQuery,
    decomposed: true,
    splitFrom: compound.query,
  };
}
