import {anthropic} from "./anthropic.js";
import {openaiChat} from "./openai-chat.js";
import {openaiResponses} from "./openai-responses.js";
import type {Protocol} from "./types.js";

export type ApiStyle = "chat" | "responses";

// Mimics the VS Code Copilot client. Unofficial; update via LLM_EXTRA_HEADERS if it ages.
const COPILOT_HEADERS: Record<string, string> = {
  "User-Agent": "GithubCopilot/1.388.0",
  "Editor-Plugin-Version": "copilot/1.388.0",
  "Editor-Version": "vscode/1.151.1",
  "Copilot-Integration-Id": "vscode-chat",
};

export type Preset = {
  baseUrl: string;
  defaultStyle: ApiStyle;
  styles: ApiStyle[];
  headers: (apiKey: string) => Record<string, string>;
};

const bearer = (apiKey: string) => ({Authorization: `Bearer ${apiKey}`});

export const PRESETS = {
  openai: {
    baseUrl: "https://api.openai.com/v1",
    defaultStyle: "chat",
    styles: ["chat", "responses"],
    headers: bearer,
  },
  openrouter: {
    baseUrl: "https://openrouter.ai/api/v1",
    defaultStyle: "chat",
    styles: ["chat", "responses"],
    headers: bearer,
  },
  anthropic: {
    baseUrl: "https://api.anthropic.com/v1",
    defaultStyle: "chat",
    styles: ["chat"],
    headers: (apiKey) => ({
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    }),
  },
  ghcp: {
    baseUrl: "https://api.githubcopilot.com",
    defaultStyle: "chat",
    styles: ["chat", "responses"],
    headers: (apiKey) => ({...bearer(apiKey), ...COPILOT_HEADERS}),
  },
} satisfies Record<string, Preset>;

export type ProviderName = keyof typeof PRESETS;
export const PROVIDER_NAMES = Object.keys(PRESETS);
export const DEFAULT_PROVIDER: ProviderName = "openai";

export function isProviderName(v: unknown): v is ProviderName {
  return typeof v === "string" && Object.hasOwn(PRESETS, v);
}

export function isApiStyle(v: unknown): v is ApiStyle {
  return v === "chat" || v === "responses";
}

export function pickProtocol(name: ProviderName, style: ApiStyle): Protocol {
  if (name === "anthropic") {
    return anthropic;
  }
  return style === "responses" ? openaiResponses : openaiChat;
}
