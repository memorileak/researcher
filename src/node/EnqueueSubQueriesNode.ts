import {assert, attempt, Trace} from "unhappy";
import {Node} from "../lib/pocketflow.js";
import {needBaseDir, needState} from "../lib/shared.js";
import {saveState} from "../lib/store.js";
import {PendingDecomposition} from "../struct/PendingDecomposition.js";
import {QueueItem} from "../struct/QueueItem.js";
import type {Shared} from "../struct/Shared.js";

export class EnqueueSubQueriesNode extends Node<Shared> {
  async post(shared: Shared): Promise<string> {
    const fmsg = (...m: (string | Trace)[]) =>
      `[EnqueueSubQueriesNode.post] ${m.join("; ")}`;
    const trc = Trace.new();
    const state = needState(shared);
    assert(
      state.pendingDecomposition.isPending(),
      fmsg("No pending decomposition", trc),
    );
    const compound = state.pendingDecomposition.item;
    assert(
      shared.reviewCommand !== "",
      fmsg("No next queries; review did not run", trc),
    );
    trc.push("compound", compound.query);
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
    const explored = state.explored;
    for (const query of shared.nextQueries) {
      explored.add(query);
    }
    const isStopping = queue.length === 0;
    state.pendingDecomposition = PendingDecomposition.new();
    state.status = isStopping ? "reporting" : "running";
    await attempt(fmsg("Save state", trc), () =>
      saveState(needBaseDir(shared), state),
    );
    return isStopping ? "finish" : "continue";
  }
}

function toSubQuery(query: string, compound: QueueItem): QueueItem {
  return QueueItem.parse({
    query,
    parentQuery: compound.parentQuery,
    parentSummary: compound.parentSummary,
    rootQuery: compound.rootQuery,
    decomposed: true,
    splitFrom: compound.query,
  });
}
