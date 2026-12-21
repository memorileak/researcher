import {readFile} from "node:fs/promises";
import {attempt, Trace} from "unhappy";
import type {AskFn} from "../struct/Shared.js";
import {parseReviewFile, waitForReview, type ReviewCommand} from "./review.js";
import {writeFileAtomic} from "./store.js";

export type Reviewed = {command: ReviewCommand; nextQueries: string[]};

export type ReviewRun = {
  file: string;
  text: string;
  message: string;
  ask: AskFn;
};

export async function runReview(run: ReviewRun): Promise<Reviewed> {
  const fmsg = (...m: (string | Trace)[]) => `[runReview] ${m.join("; ")}`;
  const trc = Trace.new();
  trc.push("file", run.file);

  await attempt(fmsg("Write review file", trc), () =>
    writeFileAtomic(run.file, run.text),
  );
  const command = await attempt(fmsg("Wait for user", trc), () =>
    waitForReview(run.ask, run.message),
  );
  if (command !== "done") {
    return {command, nextQueries: []};
  }
  const edited = await attempt(fmsg("Read review file", trc), () =>
    readFile(run.file, "utf8"),
  );
  return {command, nextQueries: parseReviewFile(edited)};
}
