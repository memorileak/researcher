import {assert, attempt, Trace} from "unhappy";
import {makeChat} from "../lib/llm.js";
import {reduceToReport} from "../lib/mapReduce.js";
import {Node} from "../lib/pocketflow.js";
import {findingToItem, reportQuestions} from "../lib/prompt.js";
import {
  needBaseDir,
  needConfig,
  needEnv,
  needFetch,
  needFindings,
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
    const fmsg = (...m: (string | Trace)[]) =>
      `[ReportNode.prep] ${m.join("; ")}`;
    const state = needState(shared);
    const env = needEnv(shared);
    const maxWords = needConfig(state).maxFinalReportWords;
    assert(maxWords !== undefined, fmsg("No maxFinalReportWords"));
    assert(env.llmContextTokens !== undefined, fmsg("No context tokens"));
    const findings = needFindings(state);
    assert(findings.length > 0, fmsg("No findings to report"));

    return {
      chat: makeChat(env, needFetch(shared)),
      findings,
      budget: inputBudget(env.llmContextTokens, maxWords),
      maxWords,
      file: reportPath(needBaseDir(shared), needSlug(state)),
    };
  }

  async exec(prep: Prep): Promise<string> {
    const fmsg = (...m: (string | Trace)[]) =>
      `[ReportNode.exec] ${m.join("; ")}`;
    const trc = Trace.new();
    trc.pushEntries({file: prep.file, findings: prep.findings.length});

    const body = await attempt(fmsg("Generate report", trc), () =>
      reduceToReport({
        questions: reportQuestions(prep.findings),
        items: prep.findings.map(findingToItem),
        budget: prep.budget,
        maxWords: prep.maxWords,
        chat: prep.chat,
      }),
    );
    const report = `${body.trim()}\n\n${renderSources(prep.findings)}\n`;
    await attempt(fmsg("Write report", trc), () =>
      writeFileAtomic(prep.file, report),
    );
    return report;
  }

  async post(shared: Shared): Promise<undefined> {
    const fmsg = (...m: (string | Trace)[]) =>
      `[ReportNode.post] ${m.join("; ")}`;
    const state = needState(shared);
    state.status = "done";
    await attempt(fmsg("Save state"), () =>
      saveState(needBaseDir(shared), state),
    );
    return undefined;
  }
}
