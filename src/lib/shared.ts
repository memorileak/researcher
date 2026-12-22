import {assert, Trace} from "unhappy";
import type {AskFn, FetchFn, Shared} from "../struct/Shared.js";
import type {ResearchState} from "../struct/ResearchState.js";

type Fmsg = (...m: (string | Trace)[]) => string;
const fmsg: Fmsg = (...m) => `[shared] ${m.join("; ")}`;

export function needState(shared: Shared): ResearchState {
  assert(shared.state.slug !== "", fmsg("No state in shared"));
  return shared.state;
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
  assert(shared.baseDir !== "", fmsg("No baseDir in shared"));
  return shared.baseDir;
}

export function needSlug(state: ResearchState): string {
  assert(state.slug !== "", fmsg("State has no slug"));
  return state.slug;
}
