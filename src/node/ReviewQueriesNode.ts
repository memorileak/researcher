import {assert, Trace} from "unhappy";
import {Node} from "../lib/pocketflow.js";
import {
  renderReviewFile,
  reviewMessage,
  type ReviewView,
} from "../lib/review.js";
import {runReview, type Reviewed} from "../lib/runReview.js";
import {needAsk, needBaseDir, needSlug, needState} from "../lib/shared.js";
import {reviewPath} from "../lib/store.js";
import type {AskFn, Shared} from "../struct/Shared.js";

type Prep = {view: ReviewView; ask: AskFn};

export class ReviewQueriesNode extends Node<Shared> {
  async prep(shared: Shared): Promise<Prep> {
    const fmsg = (...m: (string | Trace)[]) =>
      `[ReviewQueriesNode.prep] ${m.join("; ")}`;
    const state = needState(shared);
    assert(state.pendingReview.isPending(), fmsg("No pending review"));
    const finding = state.pendingReview.finding;
    const view: ReviewView = {
      file: reviewPath(needBaseDir(shared), needSlug(state)),
      query: finding.query,
      summary: finding.summary,
      background: finding.background,
      recommended: finding.recommendedQueries,
      explored: [...state.explored],
    };
    return {view, ask: needAsk(shared)};
  }

  async exec(prep: Prep): Promise<Reviewed> {
    return runReview({
      file: prep.view.file,
      text: renderReviewFile(prep.view),
      message: reviewMessage(prep.view),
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
