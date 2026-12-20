import {assert, attempt, Trace} from "unhappy";
import type {Env} from "../struct/Env.js";
import type {FetchFn} from "../struct/Shared.js";
import {PRESETS, pickProtocol} from "./providers/registry.js";
import {ChatRequest, type ChatMessage} from "./providers/types.js";

export type {ChatMessage};
export type ChatFn = (messages: ChatMessage[]) => Promise<string>;

export function makeChat(env: Env, fetchFn: FetchFn): ChatFn {
  return (messages) => chat(env, messages, fetchFn);
}

export async function chat(
  env: Env,
  messages: ChatMessage[],
  fetchFn: FetchFn,
): Promise<string> {
  const fmsg = (...m: (string | Trace)[]) => `[chat] ${m.join("; ")}`;
  const trc = Trace.new();
  assert(env.llmApiKey !== undefined, fmsg("No LLM API key", trc));
  assert(env.llmBaseUrl !== undefined, fmsg("No LLM base url", trc));
  assert(env.llmModel !== undefined, fmsg("No LLM model", trc));
  assert(env.llmProvider !== undefined, fmsg("No LLM provider", trc));
  assert(env.llmApiStyle !== undefined, fmsg("No LLM api style", trc));
  const {llmApiKey, llmBaseUrl, llmModel, llmProvider, llmApiStyle} = env;
  trc.pushEntries({
    provider: llmProvider,
    style: llmApiStyle,
    baseUrl: llmBaseUrl,
    model: llmModel,
  });

  const req = ChatRequest.new();
  req.messages = messages;
  req.model = llmModel;
  req.baseUrl = llmBaseUrl;
  req.maxOutputTokens = env.llmMaxOutputTokens;
  req.headers = mergeHeaders(
    PRESETS[llmProvider].headers(llmApiKey),
    env.llmExtraHeaders ?? {},
  );

  const protocol = pickProtocol(llmProvider, llmApiStyle);
  return attempt(fmsg("Call provider", trc), () => protocol(req, fetchFn));
}

export function mergeHeaders(
  base: Record<string, string>,
  extra: Record<string, string>,
): Record<string, string> {
  const merged = new Map<string, [string, string]>();
  for (const [k, v] of Object.entries(base)) {
    merged.set(k.toLowerCase(), [k, v]);
  }
  for (const [k, v] of Object.entries(extra)) {
    merged.set(k.toLowerCase(), [k, v]);
  }
  return Object.fromEntries(merged.values());
}
