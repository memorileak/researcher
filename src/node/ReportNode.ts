import {assert, attempt, tracer} from "unhappy";
import {makeChat} from "../lib/llm.js";
import {reduceToReport} from "../lib/map-reduce.js";
import {Node} from "../lib/pocketflow.js";
import {findingToItem, reportQuestions} from "../lib/prompt.js";
import {
  needBaseDir,
  needEnv,
  needFetch,
  needSlug,
  needState,
} from "../lib/shared.js";
import {renderSources} from "../lib/sources.js";
import {reportPath, saveState, writeFileAtomic} from "../lib/store.js";
import {inputBudget} from "../lib/tokens.js";
import type {Finding} from "../struct/Finding.js";
import type {ChatFn} from "../lib/llm.js";
import type {Shared} from "../struct/Shared.js";

type Prep = {
  chat: ChatFn;
  findings: Finding[];
  budget: number;
  maxWords: number;
  file: string;
};

export class ReportNode extends Node<Shared> {
  async prep(shared: Shared): Promise<Prep> {
    const {at} = tracer("ReportNode.prep");
    const state = needState(shared);
    const env = needEnv(shared);
    const maxWords = state.config.maxFinalReportWords;
    assert(
      at("Check context tokens"),
      env.llmContextTokens > 0,
      "No context tokens",
    );
    const findings = state.findings;
    assert(at("Check findings"), findings.length > 0, "No findings to report");

    return {
      chat: makeChat(env, needFetch(shared)),
      findings,
      budget: inputBudget(env.llmContextTokens, maxWords),
      maxWords,
      file: reportPath(needBaseDir(shared), needSlug(state)),
    };
  }

  async exec(prep: Prep): Promise<string> {
    const {at} = tracer("ReportNode.exec", {
      file: prep.file,
      findings: prep.findings.length,
    });

    const body = await attempt(at("Generate report"), () =>
      reduceToReport({
        questions: reportQuestions(prep.findings),
        items: prep.findings.map(findingToItem),
        budget: prep.budget,
        maxWords: prep.maxWords,
        chat: prep.chat,
      }),
    );
    const report = `${body.trim()}\n\n${renderSources(prep.findings)}\n`;
    await attempt(at("Write report"), () => writeFileAtomic(prep.file, report));
    return report;
  }

  async post(shared: Shared): Promise<undefined> {
    const {at} = tracer("ReportNode.post");
    const state = needState(shared);
    state.status = "done";
    await attempt(at("Save state"), () =>
      saveState(needBaseDir(shared), state),
    );
    return undefined;
  }
}
