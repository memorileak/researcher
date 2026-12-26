import {assert, tracer} from "unhappy";
import type {AskFn, FetchFn, Shared} from "../struct/Shared.js";
import type {Env} from "../struct/Env.js";
import type {QueueItem} from "../struct/QueueItem.js";
import type {ResearchState} from "../struct/ResearchState.js";

export function needState(shared: Shared): ResearchState {
  const {at} = tracer("needState");
  assert(at("Check state"), shared.state !== null, "No state in shared");
  return shared.state;
}

export function needEnv(shared: Shared): Env {
  const {at} = tracer("needEnv");
  assert(at("Check env"), shared.env !== null, "No env in shared");
  return shared.env;
}

export function needCurrent(shared: Shared): QueueItem {
  const {at} = tracer("needCurrent");
  assert(at("Check current"), shared.current !== null, "No current item");
  return shared.current;
}

export function needFetch(shared: Shared): FetchFn {
  const {at} = tracer("needFetch");
  assert(
    at("Check fetchFn"),
    shared.fetchFn !== undefined,
    "No fetchFn in shared",
  );
  return shared.fetchFn;
}

export function needAsk(shared: Shared): AskFn {
  const {at} = tracer("needAsk");
  assert(at("Check ask"), shared.ask !== undefined, "No ask in shared");
  return shared.ask;
}

export function needBaseDir(shared: Shared): string {
  const {at} = tracer("needBaseDir");
  assert(at("Check baseDir"), shared.baseDir !== "", "No baseDir in shared");
  return shared.baseDir;
}

export function needSlug(state: ResearchState): string {
  const {at} = tracer("needSlug");
  assert(at("Check slug"), state.slug !== "", "State has no slug");
  return state.slug;
}
