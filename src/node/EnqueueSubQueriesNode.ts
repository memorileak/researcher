import {assert, attempt, Trace} from "unhappy";
import {Node} from "../lib/pocketflow.js";
import {
  needBaseDir,
  needConfig,
  needExplored,
  needQueue,
  needState,
} from "../lib/shared.js";
import {saveState} from "../lib/store.js";
import {QueueItem} from "../struct/QueueItem.js";
import type {Shared} from "../struct/Shared.js";

export class EnqueueSubQueriesNode extends Node<Shared> {
  async post(shared: Shared): Promise<string> {
    const fmsg = (...m: (string | Trace)[]) =>
      `[EnqueueSubQueriesNode.post] ${m.join("; ")}`;
    const trc = Trace.new();
    const state = needState(shared);
    const compound = state.pendingDecomposition?.item;
    assert(compound !== undefined, fmsg("No pending decomposition", trc));
    assert(shared.nextQueries !== undefined, fmsg("No next queries", trc));
    trc.push("compound", compound.query);
    const queue = needQueue(state);
    if (shared.reviewCommand === "end") {
      queue.length = 0;
    }

    const added = shared.nextQueries.map((q) => toSubQuery(q, compound));
    if (needConfig(state).breadthFirst === true) {
      queue.push(...added);
    } else {
      queue.unshift(...added);
    }
    const explored = needExplored(state);
    for (const query of shared.nextQueries) {
      explored.add(query);
    }
    const isStopping = queue.length === 0;
    state.pendingDecomposition = undefined;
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
