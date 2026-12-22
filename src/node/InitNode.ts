import {assert, Trace} from "unhappy";
import {
  assertStateAbsent,
  fileExists,
  loadState,
  reportPath,
  saveState,
  slugify,
} from "../lib/store.js";
import {needBaseDir, needSlug} from "../lib/shared.js";
import {assertSearchFits, inputBudget} from "../lib/tokens.js";
import {isNonEmptyString} from "../lib/parse.js";
import type {Env} from "../struct/Env.js";
import {Node} from "../lib/pocketflow.js";
import type {Command} from "../struct/Command.js";
import {Config} from "../struct/Config.js";
import {ResearchState} from "../struct/ResearchState.js";
import type {Shared} from "../struct/Shared.js";

export class InitNode extends Node<Shared> {
  command: Command;

  constructor(command: Command) {
    super();
    this.command = command;
  }

  async post(shared: Shared): Promise<string> {
    const baseDir = needBaseDir(shared);
    const env = shared.env;
    shared.state =
      this.command.kind === "resume"
        ? await resumeState(baseDir, this.command, env)
        : await newState(baseDir, this.command, env);
    return nextAction(baseDir, shared.state);
  }
}

async function newState(
  baseDir: string,
  command: Command,
  env: Env,
): Promise<ResearchState> {
  const fmsg = (...m: (string | Trace)[]) => `[InitNode.new] ${m.join("; ")}`;
  const trc = Trace.new();
  const queries = command.queries;
  assert(queries.length > 0, fmsg("No queries", trc));
  const first = queries[0] ?? "";

  const slug = isNonEmptyString(command.slug) ? command.slug : slugify(first);
  trc.push("slug", slug);
  await assertStateAbsent(baseDir, slug);
  const config = Config.parse(command.overrides);
  assertBudget(env, config);
  const state = ResearchState.start(slug, queries, config);
  await saveState(baseDir, state);
  return state;
}

async function resumeState(
  baseDir: string,
  command: Command,
  env: Env,
): Promise<ResearchState> {
  const fmsg = (...m: (string | Trace)[]) =>
    `[InitNode.resume] ${m.join("; ")}`;
  const trc = Trace.new();
  assert(isNonEmptyString(command.slug), fmsg("No slug", trc));
  trc.push("slug", command.slug);

  const state = await loadState(baseDir, command.slug);
  const overrides = command.overrides;
  if (Object.keys(overrides).length === 0) {
    return state;
  }

  state.config = Config.parse({...state.config, ...overrides});
  assertBudget(env, state.config);
  await saveState(baseDir, state);
  return state;
}

async function nextAction(
  baseDir: string,
  state: ResearchState,
): Promise<string> {
  if (state.status === "done") {
    return doneAction(baseDir, state);
  }
  if (state.status === "reporting") {
    return "finish";
  }
  if (state.pendingReview.isPending()) {
    return "review";
  }
  if (state.pendingDecomposition.isPending()) {
    return "review-split";
  }
  if (state.queue.length === 0) {
    return "finish";
  }
  return "pick";
}

async function doneAction(
  baseDir: string,
  state: ResearchState,
): Promise<string> {
  const hasReport = await fileExists(reportPath(baseDir, needSlug(state)));
  return hasReport ? "exit" : "finish";
}

function assertBudget(env: Env, config: Config): void {
  const fmsg = (...m: (string | Trace)[]) =>
    `[InitNode.budget] ${m.join("; ")}`;
  assert(env.llmContextTokens > 0, fmsg("No context tokens"));
  inputBudget(env.llmContextTokens, config.maxFinalReportWords);
  assertSearchFits(
    env.llmContextTokens,
    config.maxContextTokens,
    config.maxSummaryWords,
  );
}
