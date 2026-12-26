import {tryCatchSync} from "unhappy";
import {z} from "zod";
import {
  type ApiStyle,
  DEFAULT_PROVIDER,
  isApiStyle,
  isProviderName,
  PRESETS,
  PROVIDER_NAMES,
  type ProviderName,
} from "../lib/providers/registry.js";
import {nonBlank} from "../lib/zod-common.js";

function required(name: string) {
  return z
    .string({error: `Missing ${name}`})
    .refine((s) => s.trim() !== "", `Missing ${name}`);
}

function blankToUndefined(v: unknown): unknown {
  return v === "" ? undefined : v;
}

function optional<T extends z.ZodType>(schema: T) {
  return z.preprocess(blankToUndefined, schema.optional());
}

function positiveInt(name: string) {
  const message = `${name} must be a positive integer`;
  return z
    .string()
    .transform(Number)
    .pipe(z.number({error: message}).int(message).positive(message));
}

function jsonValue(name: string) {
  return z.string().transform((text, ctx): unknown => {
    const rs = tryCatchSync(() => JSON.parse(text));
    if (rs.error === null) {
      return rs.data;
    }
    ctx.issues.push({
      code: "custom",
      message: `${name} is not valid JSON`,
      input: text,
    });
    return z.NEVER;
  });
}

const EnvVars = z.object({
  BRAVE_API_KEY: required("BRAVE_API_KEY"),
  LLM_API_KEY: required("LLM_API_KEY"),
  LLM_MODEL: required("LLM_MODEL"),
  LLM_CONTEXT_TOKENS: required("LLM_CONTEXT_TOKENS").pipe(
    positiveInt("LLM_CONTEXT_TOKENS"),
  ),
  LLM_BASE_URL: optional(nonBlank),
  LLM_PROVIDER: z.preprocess(
    blankToUndefined,
    z
      .custom<ProviderName>(
        isProviderName,
        `Invalid LLM_PROVIDER; valid: ${PROVIDER_NAMES.join(", ")}`,
      )
      .default(DEFAULT_PROVIDER),
  ),
  LLM_API_STYLE: optional(
    z.custom<ApiStyle>(
      isApiStyle,
      "Invalid LLM_API_STYLE; valid: chat, responses",
    ),
  ),
  LLM_MAX_OUTPUT_TOKENS: optional(positiveInt("LLM_MAX_OUTPUT_TOKENS")),
  LLM_EXTRA_HEADERS: optional(
    jsonValue("LLM_EXTRA_HEADERS").pipe(z.record(z.string(), z.string())),
  ),
});

export const Env = EnvVars.transform(toEnv);
export type Env = z.output<typeof Env>;

function toEnv(vars: z.output<typeof EnvVars>, ctx: z.RefinementCtx) {
  const provider = vars.LLM_PROVIDER;
  const preset = PRESETS[provider];
  const style = vars.LLM_API_STYLE ?? preset.defaultStyle;
  const supported: string[] = preset.styles;
  if (!supported.includes(style)) {
    ctx.issues.push({
      code: "custom",
      message: `LLM_API_STYLE ${style} is not supported by provider ${provider}`,
      path: ["LLM_API_STYLE"],
      input: style,
    });
    return z.NEVER;
  }
  return {
    braveApiKey: vars.BRAVE_API_KEY,
    llmApiKey: vars.LLM_API_KEY,
    llmBaseUrl: vars.LLM_BASE_URL?.replace(/\/+$/, "") ?? preset.baseUrl,
    llmModel: vars.LLM_MODEL,
    llmContextTokens: vars.LLM_CONTEXT_TOKENS,
    llmProvider: provider,
    llmApiStyle: style,
    llmMaxOutputTokens: vars.LLM_MAX_OUTPUT_TOKENS ?? 0,
    llmExtraHeaders: vars.LLM_EXTRA_HEADERS ?? {},
  };
}
