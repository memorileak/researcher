import {assert, tracer} from "unhappy";
import {Node} from "../lib/pocketflow.js";
import {
  renderReviewFile,
  reviewMessage,
  type ReviewView,
} from "../lib/review.js";
import {runReview, type Reviewed} from "../lib/run-review.js";
import {needAsk, needBaseDir, needSlug, needState} from "../lib/shared.js";
import {reviewPath} from "../lib/store.js";
import type {AskFn, Shared} from "../struct/Shared.js";

type Prep = {view: ReviewView; ask: AskFn};

export class ReviewQueriesNode extends Node<Shared> {
  async prep(shared: Shared): Promise<Prep> {
    const {at} = tracer("ReviewQueriesNode.prep");
    const state = needState(shared);
    const pending = state.pendingReview;
    assert(at("Check pending"), pending !== null, "No pending review");
    const finding = pending.finding;
    const view: ReviewView = {
      file: reviewPath(needBaseDir(shared), needSlug(state)),
      query: finding.query,
      summary: finding.summary,
      background: finding.background,
      recommended: finding.recommendedQueries,
      explored: state.explored,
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
