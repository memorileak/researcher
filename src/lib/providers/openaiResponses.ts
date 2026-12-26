import {assert, attempt, tracer} from "unhappy";
import {postJson, validReq} from "./http.js";
import type {Protocol} from "./types.js";

export const openaiResponses: Protocol = async (req, fetchFn) => {
  const {at} = tracer("openaiResponses", {
    model: req.model,
    baseUrl: req.baseUrl,
  });
  const r = validReq(req, at);
  const body: Record<string, unknown> = {model: r.model, input: r.messages};
  if (r.maxOutputTokens > 0) {
    body["max_output_tokens"] = r.maxOutputTokens;
  }

  const reply = await postJson(
    `${r.baseUrl}/responses`,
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
  const output: unknown = "output" in body ? body.output : undefined;
  assert(at("Check output"), Array.isArray(output), "No output");

  const text = output.flatMap(messageParts).join("");
  assert(at("Check text"), text.trim() !== "", "Empty content");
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
