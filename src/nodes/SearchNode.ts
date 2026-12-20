import {assert, attempt, Trace} from "unhappy";
import {braveSearch} from "../lib/brave.js";
import {Node} from "../lib/pocketflow.js";
import {needConfig, needEnv, needFetch, needState} from "../lib/shared.js";
import type {Env} from "../struct/Env.js";
import type {SearchResult} from "../struct/SearchResult.js";
import type {FetchFn, Shared} from "../struct/Shared.js";

type Prep = {
  env: Env;
  query: string;
  topK: number;
  maxContextTokens: number;
  fetchFn: FetchFn;
};

export class SearchNode extends Node<Shared> {
  async prep(shared: Shared): Promise<Prep> {
    const fmsg = (...m: (string | Trace)[]) =>
      `[SearchNode.prep] ${m.join("; ")}`;
    assert(shared.current?.query !== undefined, fmsg("No current query"));
    const config = needConfig(needState(shared));
    assert(config.searchTopK !== undefined, fmsg("No searchTopK"));
    assert(config.maxContextTokens !== undefined, fmsg("No maxContextTokens"));
    return {
      maxContextTokens: config.maxContextTokens,
      env: needEnv(shared),
      query: shared.current.query,
      topK: config.searchTopK,
      fetchFn: needFetch(shared),
    };
  }

  async exec(prep: Prep): Promise<SearchResult[]> {
    const fmsg = (...m: (string | Trace)[]) =>
      `[SearchNode.exec] ${m.join("; ")}`;
    const trc = Trace.new();
    trc.push("query", prep.query);
    return attempt(fmsg("Brave search", trc), () =>
      braveSearch(
        prep.env,
        prep.query,
        {topK: prep.topK, maxContextTokens: prep.maxContextTokens},
        prep.fetchFn,
      ),
    );
  }

  async post(
    shared: Shared,
    _prep: unknown,
    results: SearchResult[],
  ): Promise<undefined> {
    shared.results = results;
    return undefined;
  }
}
