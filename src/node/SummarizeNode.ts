import {assert, attempt, Trace} from "unhappy";
import {makeChat} from "../lib/llm.js";
import {Node} from "../lib/pocketflow.js";
import {
  buildSummaryPrompt,
  parseSummaryResponse,
  toFinding,
} from "../lib/prompt.js";
import {
  needBaseDir,
  needConfig,
  needEnv,
  needExplored,
  needFetch,
  needFindings,
  needState,
} from "../lib/shared.js";
import {saveState} from "../lib/store.js";
import type {Config} from "../struct/Config.js";
import type {Env} from "../struct/Env.js";
import type {Finding} from "../struct/Finding.js";
import {PendingReview} from "../struct/PendingReview.js";
import type {QueueItem} from "../struct/QueueItem.js";
import type {SearchResult} from "../struct/SearchResult.js";
import type {FetchFn, Shared} from "../struct/Shared.js";

type Prep = {
  env: Env;
  fetchFn: FetchFn;
  item: QueueItem;
  results: SearchResult[];
  explored: string[];
  config: Config;
};

export class SummarizeNode extends Node<Shared> {
  async prep(shared: Shared): Promise<Prep> {
    const fmsg = (...m: (string | Trace)[]) =>
      `[SummarizeNode.prep] ${m.join("; ")}`;
    assert(shared.current !== undefined, fmsg("No current item"));
    assert(shared.results !== undefined, fmsg("No search results"));
    const state = needState(shared);
    return {
      env: needEnv(shared),
      fetchFn: needFetch(shared),
      item: shared.current,
      results: shared.results,
      explored: [...needExplored(state)],
      config: needConfig(state),
    };
  }

  async exec(prep: Prep): Promise<Finding> {
    const fmsg = (...m: (string | Trace)[]) =>
      `[SummarizeNode.exec] ${m.join("; ")}`;
    const trc = Trace.new();
    trc.push("query", prep.item.query);
    const chat = makeChat(prep.env, prep.fetchFn);

    const reply = await attempt(fmsg("LLM call", trc), () =>
      chat([{role: "user", content: buildSummaryPrompt(prep)}]),
    );
    const parsed = await attempt(fmsg("Parse LLM reply", trc), async () =>
      parseSummaryResponse(reply, prep.config.enrich === true),
    );
    return toFinding(prep.item, prep.results, parsed);
  }

  async post(shared: Shared, prep: Prep, finding: Finding): Promise<undefined> {
    const fmsg = (...m: (string | Trace)[]) =>
      `[SummarizeNode.post] ${m.join("; ")}`;
    const trc = Trace.new();
    trc.push("query", prep.item.query);
    const state = needState(shared);

    const pending = PendingReview.new();
    pending.item = prep.item;
    pending.finding = finding;
    needFindings(state).push(finding);
    state.pendingReview = pending;
    await attempt(fmsg("Save state", trc), () =>
      saveState(needBaseDir(shared), state),
    );
    return undefined;
  }
}
