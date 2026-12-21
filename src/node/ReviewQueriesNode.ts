import {readFile} from "node:fs/promises";
import {assert, attempt, Trace} from "unhappy";
import {Node} from "../lib/pocketflow.js";
import {
  parseReviewFile,
  renderReviewFile,
  reviewMessage,
  waitForReview,
  type ReviewCommand,
  type ReviewView,
} from "../lib/review.js";
import {
  needAsk,
  needBaseDir,
  needExplored,
  needSlug,
  needState,
} from "../lib/shared.js";
import {reviewPath, writeFileAtomic} from "../lib/store.js";
import type {AskFn, Shared} from "../struct/Shared.js";

type Reviewed = {command: ReviewCommand; nextQueries: string[]};

type Prep = {view: ReviewView; ask: AskFn};

export class ReviewQueriesNode extends Node<Shared> {
  async prep(shared: Shared): Promise<Prep> {
    const fmsg = (...m: (string | Trace)[]) =>
      `[ReviewQueriesNode.prep] ${m.join("; ")}`;
    const state = needState(shared);
    const finding = state.pendingReview?.finding;
    const recommended = finding?.recommendedQueries;
    assert(recommended !== undefined, fmsg("No pending review"));
    assert(finding?.query !== undefined, fmsg("No pending query"));
    assert(finding.summary !== undefined, fmsg("No pending summary"));
    assert(finding.background !== undefined, fmsg("No pending background"));
    const view: ReviewView = {
      file: reviewPath(needBaseDir(shared), needSlug(state)),
      query: finding.query,
      summary: finding.summary,
      background: finding.background,
      recommended,
      explored: [...needExplored(state)],
    };
    return {view, ask: needAsk(shared)};
  }

  async exec(prep: Prep): Promise<Reviewed> {
    const fmsg = (...m: (string | Trace)[]) =>
      `[ReviewQueriesNode.exec] ${m.join("; ")}`;
    const trc = Trace.new();
    trc.push("file", prep.view.file);

    const text = renderReviewFile(prep.view);
    await attempt(fmsg("Write review file", trc), () =>
      writeFileAtomic(prep.view.file, text),
    );
    const command = await attempt(fmsg("Wait for user", trc), () =>
      waitForReview(prep.ask, reviewMessage(prep.view)),
    );
    if (command !== "done") {
      return {command, nextQueries: []};
    }
    const edited = await attempt(fmsg("Read review file", trc), () =>
      readFile(prep.view.file, "utf8"),
    );
    return {command, nextQueries: parseReviewFile(edited)};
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
