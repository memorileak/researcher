import {readFile} from "node:fs/promises";
import {attempt, tracer} from "unhappy";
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
  const {at} = tracer("runReview", {file: run.file});

  await attempt(at("Write review file"), () =>
    writeFileAtomic(run.file, run.text),
  );
  const command = await attempt(at("Wait for user"), () =>
    waitForReview(run.ask, run.message),
  );
  if (command !== "done") {
    return {command, nextQueries: []};
  }
  const edited = await attempt(at("Read review file"), () =>
    readFile(run.file, "utf8"),
  );
  return {command, nextQueries: parseReviewFile(edited)};
}
