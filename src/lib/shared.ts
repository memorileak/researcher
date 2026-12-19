import {assert, Trace} from "unhappy";
import type {Config} from "../struct/Config.js";
import type {Env} from "../struct/Env.js";
import type {Finding} from "../struct/Finding.js";
import type {QueueItem} from "../struct/QueueItem.js";
import type {AskFn, FetchFn, Shared} from "../struct/Shared.js";
import type {ResearchState} from "../struct/ResearchState.js";

type Fmsg = (...m: (string | Trace)[]) => string;
const fmsg: Fmsg = (...m) => `[shared] ${m.join("; ")}`;

export function needState(shared: Shared): ResearchState {
  assert(shared.state !== undefined, fmsg("No state in shared"));
  return shared.state;
}

export function needEnv(shared: Shared): Env {
  assert(shared.env !== undefined, fmsg("No env in shared"));
  return shared.env;
}

export function needFetch(shared: Shared): FetchFn {
  assert(shared.fetchFn !== undefined, fmsg("No fetchFn in shared"));
  return shared.fetchFn;
}

export function needAsk(shared: Shared): AskFn {
  assert(shared.ask !== undefined, fmsg("No ask in shared"));
  return shared.ask;
}

export function needBaseDir(shared: Shared): string {
  assert(shared.baseDir !== undefined, fmsg("No baseDir in shared"));
  return shared.baseDir;
}

export function needConfig(state: ResearchState): Config {
  assert(state.config !== undefined, fmsg("State has no config"));
  return state.config;
}

export function needSlug(state: ResearchState): string {
  assert(state.slug !== undefined, fmsg("State has no slug"));
  return state.slug;
}

export function needQueue(state: ResearchState): QueueItem[] {
  assert(state.queue !== undefined, fmsg("State has no queue"));
  return state.queue;
}

export function needExplored(state: ResearchState): Set<string> {
  assert(state.explored !== undefined, fmsg("State has no explored"));
  return state.explored;
}

export function needFindings(state: ResearchState): Finding[] {
  assert(state.findings !== undefined, fmsg("State has no findings"));
  return state.findings;
}
