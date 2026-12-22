import {assert, attempt, Trace} from "unhappy";
import {postJson, validReq} from "./http.js";
import type {Protocol} from "./types.js";

export const DEFAULT_MAX_TOKENS = 16384;

export const anthropic: Protocol = async (req, fetchFn) => {
  const fmsg = (...m: (string | Trace)[]) => `[anthropic] ${m.join("; ")}`;
  const r = validReq(req, fmsg);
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
  return attempt(fmsg("Extract content"), async () => extractText(reply));
};

function extractText(body: unknown): string {
  const fmsg = (...m: (string | Trace)[]) => `[extractText] ${m.join("; ")}`;
  const trc = Trace.new();
  trc.push("body", body);
  assert(typeof body === "object" && body !== null, fmsg("Not an object", trc));
  const content: unknown = "content" in body ? body.content : undefined;
  assert(Array.isArray(content), fmsg("No content", trc));

  const text = content.flatMap(textBlock).join("");
  assert(text.trim() !== "", fmsg("Empty content", trc));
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
