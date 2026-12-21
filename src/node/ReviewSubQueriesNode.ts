import {assert, Trace} from "unhappy";
import {Node} from "../lib/pocketflow.js";
import {
  renderSubQueryReviewFile,
  subQueryReviewMessage,
  type SubQueryReviewView,
} from "../lib/review.js";
import {runReview, type Reviewed} from "../lib/runReview.js";
import {
  needAsk,
  needBaseDir,
  needExplored,
  needSlug,
  needState,
} from "../lib/shared.js";
import {reviewPath} from "../lib/store.js";
import type {AskFn, Shared} from "../struct/Shared.js";

type Prep = {view: SubQueryReviewView; ask: AskFn};

export class ReviewSubQueriesNode extends Node<Shared> {
  async prep(shared: Shared): Promise<Prep> {
    const fmsg = (...m: (string | Trace)[]) =>
      `[ReviewSubQueriesNode.prep] ${m.join("; ")}`;
    const state = needState(shared);
    const pending = state.pendingDecomposition;
    assert(pending?.item !== undefined, fmsg("No pending decomposition"));
    assert(pending.subQueries !== undefined, fmsg("No pending sub-queries"));
    assert(pending.item.query !== undefined, fmsg("No compound query"));
    assert(pending.item.rootQuery !== undefined, fmsg("No root query"));
    const view: SubQueryReviewView = {
      file: reviewPath(needBaseDir(shared), needSlug(state)),
      compound: pending.item.query,
      root: pending.item.rootQuery,
      subQueries: pending.subQueries,
      explored: [...needExplored(state)],
    };
    return {view, ask: needAsk(shared)};
  }

  async exec(prep: Prep): Promise<Reviewed> {
    return runReview({
      file: prep.view.file,
      text: renderSubQueryReviewFile(prep.view),
      message: subQueryReviewMessage(prep.view),
      ask: prep.ask,
    });
  }

  async post(
    shared: Shared,
    _prep: unknown,
    reviewed: Reviewed,
  ): Promise<undefined> {
    shared.nextQueries = reviewed.nextQueries;
    shared.reviewCommand = reviewed.command;
    return undefined;
  }
}
