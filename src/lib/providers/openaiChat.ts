import {assert, attempt, tracer} from "unhappy";
import {isNonEmptyArray, isNonEmptyString, isObject} from "../parse.js";
import {postJson, validReq} from "./http.js";
import type {Protocol} from "./types.js";

export const openaiChat: Protocol = async (req, fetchFn) => {
  const {at} = tracer("openaiChat", {model: req.model, baseUrl: req.baseUrl});
  const r = validReq(req, at);
  const body: Record<string, unknown> = {model: r.model, messages: r.messages};
  if (r.maxOutputTokens > 0) {
    body["max_tokens"] = r.maxOutputTokens;
  }

  const reply = await postJson(
    `${r.baseUrl}/chat/completions`,
    r.headers,
    body,
    fetchFn,
  );
  return attempt(at("Extract content"), async () => extractContent(reply));
};

function extractContent(body: unknown): string {
  const {at} = tracer("extractContent", {body});
  assert(at("Check body"), isObject(body), "Not an object");
  const choices: unknown = "choices" in body ? body.choices : undefined;
  assert(at("Check choices"), isNonEmptyArray(choices), "No choices");

  const first: unknown = choices[0];
  assert(at("Check choice"), isObject(first), "Bad choice");
  const message: unknown = "message" in first ? first.message : undefined;
  assert(at("Check message"), isObject(message), "No message");
  const content: unknown = "content" in message ? message.content : undefined;
  assert(at("Check content"), isNonEmptyString(content), "Empty content");
  return content;
}
