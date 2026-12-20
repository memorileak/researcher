import {assert, attempt, Trace} from "unhappy";
import {postJson, validReq} from "./http.js";
import type {Protocol} from "./types.js";

export const openaiResponses: Protocol = async (req, fetchFn) => {
  const fmsg = (...m: (string | Trace)[]) =>
    `[openaiResponses] ${m.join("; ")}`;
  const r = validReq(req, fmsg);
  const body: Record<string, unknown> = {model: r.model, input: r.messages};
  if (r.maxOutputTokens !== undefined) {
    body["max_output_tokens"] = r.maxOutputTokens;
  }

  const reply = await postJson(
    `${r.baseUrl}/responses`,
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
  const output: unknown = "output" in body ? body.output : undefined;
  assert(Array.isArray(output), fmsg("No output", trc));

  const text = output.flatMap(messageParts).join("");
  assert(text.trim() !== "", fmsg("Empty content", trc));
  return text;
}

function messageParts(item: unknown): string[] {
  if (typeof item !== "object" || item === null) {
    return [];
  }
  if (!("type" in item) || item.type !== "message") {
    return [];
  }
  const content: unknown = "content" in item ? item.content : undefined;
  if (!Array.isArray(content)) {
    return [];
  }
  return content.flatMap(outputText);
}

function outputText(part: unknown): string[] {
  if (typeof part !== "object" || part === null) {
    return [];
  }
  if (!("type" in part) || part.type !== "output_text") {
    return [];
  }
  return "text" in part && typeof part.text === "string" ? [part.text] : [];
}
