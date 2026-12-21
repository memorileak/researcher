import {assert, attempt, Trace} from "unhappy";
import {makeChat} from "../lib/llm.js";
import {Node} from "../lib/pocketflow.js";
import {buildDecomposePrompt, parseDecomposeResponse} from "../lib/prompt.js";
import {
  needBaseDir,
  needConfig,
  needEnv,
  needFetch,
  needState,
} from "../lib/shared.js";
import {saveState} from "../lib/store.js";
import type {Config} from "../struct/Config.js";
import type {Decomposition} from "../struct/Decomposition.js";
import type {Env} from "../struct/Env.js";
import {PendingDecomposition} from "../struct/PendingDecomposition.js";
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
    const fmsg = (...m: (string | Trace)[]) =>
      `[DecomposeNode.prep] ${m.join("; ")}`;
    assert(shared.current !== undefined, fmsg("No current item"));
    return {
      env: needEnv(shared),
      fetchFn: needFetch(shared),
      item: shared.current,
      config: needConfig(needState(shared)),
    };
  }

  async exec(prep: Prep): Promise<Decomposition | undefined> {
    const fmsg = (...m: (string | Trace)[]) =>
      `[DecomposeNode.exec] ${m.join("; ")}`;
    const trc = Trace.new();
    trc.push("query", prep.item.query);
    if (isSkipped(prep)) {
      return undefined;
    }
    const chat = makeChat(prep.env, prep.fetchFn);
    const reply = await attempt(fmsg("LLM call", trc), () =>
      chat([
        {role: "user", content: buildDecomposePrompt(prep.item, prep.config)},
      ]),
    );
    return attempt(fmsg("Parse LLM reply", trc), async () =>
      parseDecomposeResponse(reply),
    );
  }

  async post(
    shared: Shared,
    prep: Prep,
    decomposition: Decomposition | undefined,
  ): Promise<string> {
    const fmsg = (...m: (string | Trace)[]) =>
      `[DecomposeNode.post] ${m.join("; ")}`;
    const trc = Trace.new();
    trc.push("query", prep.item.query);
    if (decomposition === undefined || decomposition.atomic === true) {
      return "search";
    }
    assert(decomposition.subQueries !== undefined, fmsg("No subQueries", trc));

    const state = needState(shared);
    const pending = PendingDecomposition.new();
    pending.item = prep.item;
    pending.subQueries = decomposition.subQueries;
    state.pendingDecomposition = pending;
    await attempt(fmsg("Save state", trc), () =>
      saveState(needBaseDir(shared), state),
    );
    return "split";
  }
}

function isSkipped(prep: Prep): boolean {
  return prep.config.decompose !== true || prep.item.decomposed === true;
}
