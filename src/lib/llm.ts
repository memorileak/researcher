import {assert, attempt, tracer} from "unhappy";
import {isNonEmptyString} from "./parse.js";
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
  const {llmApiKey, llmBaseUrl, llmModel, llmProvider, llmApiStyle} = env;
  const {at} = tracer("chat", {
    provider: llmProvider,
    style: llmApiStyle,
    baseUrl: llmBaseUrl,
    model: llmModel,
  });
  assert(at("Check API key"), isNonEmptyString(llmApiKey), "No LLM API key");
  assert(at("Check base url"), isNonEmptyString(llmBaseUrl), "No LLM base url");
  assert(at("Check model"), isNonEmptyString(llmModel), "No LLM model");

  const req = ChatRequest.new();
  req.messages = messages;
  req.model = llmModel;
  req.baseUrl = llmBaseUrl;
  req.maxOutputTokens = env.llmMaxOutputTokens;
  req.headers = mergeHeaders(
    PRESETS[llmProvider].headers(llmApiKey),
    env.llmExtraHeaders,
  );

  const protocol = pickProtocol(llmProvider, llmApiStyle);
  return attempt(at("Call provider"), () => protocol(req, fetchFn));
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
