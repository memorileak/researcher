import {assert, attempt, tracer} from "unhappy";
import {postJson, validReq} from "./http.js";
import type {Protocol} from "./types.js";

export const DEFAULT_MAX_TOKENS = 16384;

export const anthropic: Protocol = async (req, fetchFn) => {
  const {at} = tracer("anthropic", {model: req.model, baseUrl: req.baseUrl});
  const r = validReq(req, at);
  const system = r.messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");
  const messages = r.messages.filter((m) => m.role !== "system");
  const body: Record<string, unknown> = {
    model: r.model,
    max_tokens: maxTokens(r.maxOutputTokens),
    messages,
  };
  if (system !== "") {
    body["system"] = system;
  }

  const reply = await postJson(
    `${r.baseUrl}/messages`,
    r.headers,
    body,
    fetchFn,
  );
  return attempt(at("Extract content"), async () => extractText(reply));
};

function extractText(body: unknown): string {
  const {at} = tracer("extractText", {body});
  assert(
    at("Check body"),
    typeof body === "object" && body !== null,
    "Not an object",
  );
  const content: unknown = "content" in body ? body.content : undefined;
  assert(at("Check content"), Array.isArray(content), "No content");

  const text = content.flatMap(textBlock).join("");
  assert(at("Check text"), text.trim() !== "", "Empty content");
  return text;
}

function textBlock(block: unknown): string[] {
  if (typeof block !== "object" || block === null) {
    return [];
  }
  if (!("type" in block) || block.type !== "text") {
    return [];
  }
  return "text" in block && typeof block.text === "string" ? [block.text] : [];
}

function maxTokens(requested: number): number {
  return requested > 0 ? requested : DEFAULT_MAX_TOKENS;
}
