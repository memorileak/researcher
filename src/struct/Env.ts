import {assert, Trace} from "unhappy";
import {asRecord, isNonEmptyString} from "../lib/parse.js";

const DEFAULT_LLM_BASE_URL = "https://api.openai.com/v1";

export class Env {
  braveApiKey: string | undefined;
  llmApiKey: string | undefined;
  llmBaseUrl: string | undefined;
  llmModel: string | undefined;
  llmContextTokens: number | undefined;

  static new(): Env {
    const o = new Env();
    o.braveApiKey = undefined;
    o.llmApiKey = undefined;
    o.llmBaseUrl = undefined;
    o.llmModel = undefined;
    o.llmContextTokens = undefined;
    return o;
  }

  static parse(raw: unknown): Env {
    const fmsg = (...m: (string | Trace)[]) => `[Env.parse] ${m.join("; ")}`;
    const trc = Trace.new();
    const rec = asRecord(raw, fmsg, trc);

    const braveApiKey = rec["BRAVE_API_KEY"];
    const llmApiKey = rec["LLM_API_KEY"];
    const llmModel = rec["LLM_MODEL"];
    const baseUrl = rec["LLM_BASE_URL"];
    const contextRaw = rec["LLM_CONTEXT_TOKENS"];

    assert(isNonEmptyString(braveApiKey), fmsg("Missing BRAVE_API_KEY"));
    assert(isNonEmptyString(llmApiKey), fmsg("Missing LLM_API_KEY"));
    assert(isNonEmptyString(llmModel), fmsg("Missing LLM_MODEL"));
    assert(isNonEmptyString(contextRaw), fmsg("Missing LLM_CONTEXT_TOKENS"));
    const contextTokens = Number(contextRaw);
    assert(
      Number.isInteger(contextTokens) && contextTokens > 0,
      fmsg("LLM_CONTEXT_TOKENS must be a positive integer", trc),
    );

    const o = Env.new();
    o.braveApiKey = braveApiKey;
    o.llmApiKey = llmApiKey;
    o.llmModel = llmModel;
    o.llmBaseUrl = isNonEmptyString(baseUrl)
      ? baseUrl.replace(/\/+$/, "")
      : DEFAULT_LLM_BASE_URL;
    o.llmContextTokens = contextTokens;
    return o;
  }
}
