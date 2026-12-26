import {attempt, tracer} from "unhappy";
import {makeChat} from "../lib/llm.js";
import {Node} from "../lib/pocketflow.js";
import {
  buildSummaryPrompt,
  parseSummaryResponse,
  toFinding,
} from "../lib/prompt.js";
import {
  needBaseDir,
  needCurrent,
  needEnv,
  needFetch,
  needState,
} from "../lib/shared.js";
import {saveState} from "../lib/store.js";
import type {Config} from "../struct/Config.js";
import type {Env} from "../struct/Env.js";
import type {Finding} from "../struct/Finding.js";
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
    const state = needState(shared);
    return {
      env: needEnv(shared),
      fetchFn: needFetch(shared),
      item: needCurrent(shared),
      results: shared.results,
      explored: state.explored,
      config: state.config,
    };
  }

  async exec(prep: Prep): Promise<Finding> {
    const {at} = tracer("SummarizeNode.exec", {query: prep.item.query});
    const chat = makeChat(prep.env, prep.fetchFn);

    const reply = await attempt(at("LLM call"), () =>
      chat([{role: "user", content: buildSummaryPrompt(prep)}]),
    );
    const parsed = await attempt(at("Parse LLM reply"), async () =>
      parseSummaryResponse(reply, prep.config.enrich),
    );
    return toFinding(prep.item, prep.results, parsed);
  }

  async post(shared: Shared, prep: Prep, finding: Finding): Promise<undefined> {
    const {at} = tracer("SummarizeNode.post", {query: prep.item.query});
    const state = needState(shared);

    state.findings.push(finding);
    state.pendingReview = {item: prep.item, finding};
    await attempt(at("Save state"), () =>
      saveState(needBaseDir(shared), state),
    );
    return undefined;
  }
}
