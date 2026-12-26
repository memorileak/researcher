import {attempt, tracer} from "unhappy";
import {makeChat} from "../lib/llm.js";
import {Node} from "../lib/pocketflow.js";
import {buildDecomposePrompt, parseDecomposeResponse} from "../lib/prompt.js";
import {
  needBaseDir,
  needCurrent,
  needEnv,
  needFetch,
  needState,
} from "../lib/shared.js";
import {saveState} from "../lib/store.js";
import type {Config} from "../struct/Config.js";
import type {Decomposition} from "../struct/Decomposition.js";
import type {Env} from "../struct/Env.js";
import type {QueueItem} from "../struct/QueueItem.js";
import type {FetchFn, Shared} from "../struct/Shared.js";

type Prep = {
  env: Env;
  fetchFn: FetchFn;
  item: QueueItem;
  config: Config;
};

export class DecomposeNode extends Node<Shared> {
  async prep(shared: Shared): Promise<Prep> {
    return {
      env: needEnv(shared),
      fetchFn: needFetch(shared),
      item: needCurrent(shared),
      config: needState(shared).config,
    };
  }

  async exec(prep: Prep): Promise<Decomposition | undefined> {
    const {at} = tracer("DecomposeNode.exec", {query: prep.item.query});
    if (isSkipped(prep)) {
      return undefined;
    }
    const chat = makeChat(prep.env, prep.fetchFn);
    const reply = await attempt(at("LLM call"), () =>
      chat([
        {role: "user", content: buildDecomposePrompt(prep.item, prep.config)},
      ]),
    );
    return attempt(at("Parse LLM reply"), async () =>
      parseDecomposeResponse(reply),
    );
  }

  async post(
    shared: Shared,
    prep: Prep,
    decomposition: Decomposition | undefined,
  ): Promise<string> {
    const {at} = tracer("DecomposeNode.post", {query: prep.item.query});
    if (decomposition === undefined || decomposition.atomic) {
      return "search";
    }

    const state = needState(shared);
    state.pendingDecomposition = {
      item: prep.item,
      subQueries: decomposition.subQueries,
    };
    await attempt(at("Save state"), () =>
      saveState(needBaseDir(shared), state),
    );
    return "split";
  }
}

function isSkipped(prep: Prep): boolean {
  return !prep.config.decompose || prep.item.decomposed;
}
