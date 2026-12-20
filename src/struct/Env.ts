import {assert, attemptSync, Trace} from "unhappy";
import {asRecord, isNonEmptyString} from "../lib/parse.js";

import {
  type ApiStyle,
  DEFAULT_PROVIDER,
  isApiStyle,
  isProviderName,
  PRESETS,
  PROVIDER_NAMES,
  type ProviderName,
} from "../lib/providers/registry.js";

export class Env {
  braveApiKey: string | undefined;
  llmApiKey: string | undefined;
  llmBaseUrl: string | undefined;
  llmModel: string | undefined;
  llmContextTokens: number | undefined;
  llmProvider: ProviderName | undefined;
  llmApiStyle: ApiStyle | undefined;
  llmMaxOutputTokens: number | undefined;
  llmExtraHeaders: Record<string, string> | undefined;

  static new(): Env {
    const o = new Env();
    o.braveApiKey = undefined;
    o.llmApiKey = undefined;
    o.llmBaseUrl = undefined;
    o.llmModel = undefined;
    o.llmContextTokens = undefined;
    o.llmProvider = undefined;
    o.llmApiStyle = undefined;
    o.llmMaxOutputTokens = undefined;
    o.llmExtraHeaders = undefined;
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

    const provider = parseProvider(rec["LLM_PROVIDER"]);
    const style = parseStyle(rec["LLM_API_STYLE"], provider);
    const maxOut = parseMaxOutput(rec["LLM_MAX_OUTPUT_TOKENS"]);
    const extra = parseExtraHeaders(rec["LLM_EXTRA_HEADERS"]);

    const o = Env.new();
    o.braveApiKey = braveApiKey;
    o.llmApiKey = llmApiKey;
    o.llmModel = llmModel;
    o.llmBaseUrl = isNonEmptyString(baseUrl)
      ? baseUrl.replace(/\/+$/, "")
      : PRESETS[provider].baseUrl;
    o.llmContextTokens = contextTokens;
    o.llmProvider = provider;
    o.llmApiStyle = style;
    o.llmMaxOutputTokens = maxOut;
    o.llmExtraHeaders = extra;
    return o;
  }
}

function fmsg(...m: (string | Trace)[]): string {
  return `[Env.parse] ${m.join("; ")}`;
}

function parseProvider(raw: unknown): ProviderName {
  if (raw === undefined || raw === "") {
    return DEFAULT_PROVIDER;
  }
  assert(
    isProviderName(raw),
    fmsg(`Invalid LLM_PROVIDER; valid: ${PROVIDER_NAMES.join(", ")}`),
  );
  return raw;
}

function parseStyle(raw: unknown, provider: ProviderName): ApiStyle {
  const preset = PRESETS[provider];
  if (raw === undefined || raw === "") {
    return preset.defaultStyle;
  }
  assert(
    isApiStyle(raw),
    fmsg("Invalid LLM_API_STYLE; valid: chat, responses"),
  );
  const supported: string[] = preset.styles;
  assert(
    supported.includes(raw),
    fmsg(`LLM_API_STYLE ${raw} is not supported by provider ${provider}`),
  );
  return raw;
}

function parseMaxOutput(raw: unknown): number | undefined {
  if (raw === undefined || raw === "") {
    return undefined;
  }
  const n = Number(raw);
  assert(
    Number.isInteger(n) && n > 0,
    fmsg("LLM_MAX_OUTPUT_TOKENS must be a positive integer"),
  );
  return n;
}

function parseExtraHeaders(raw: unknown): Record<string, string> {
  if (raw === undefined || raw === "") {
    return {};
  }
  assert(typeof raw === "string", fmsg("LLM_EXTRA_HEADERS must be a string"));
  const parsed = attemptSync<unknown>(
    fmsg("LLM_EXTRA_HEADERS is not valid JSON"),
    () => JSON.parse(raw),
  );
  const trc = Trace.new();
  const rec = asRecord(parsed, fmsg, trc);
  const entries = Object.entries(rec);
  assert(
    entries.every(([, v]) => typeof v === "string"),
    fmsg("LLM_EXTRA_HEADERS values must be strings"),
  );
  return Object.fromEntries(entries.map(([k, v]) => [k, String(v)]));
}
