import {assert, attempt, Trace} from "unhappy";
import {postJson, validReq} from "./http.js";
import type {Protocol} from "./types.js";

export const openaiChat: Protocol = async (req, fetchFn) => {
  const fmsg = (...m: (string | Trace)[]) => `[openaiChat] ${m.join("; ")}`;
  const r = validReq(req, fmsg);
  const body: Record<string, unknown> = {model: r.model, messages: r.messages};
  if (r.maxOutputTokens !== undefined) {
    body["max_tokens"] = r.maxOutputTokens;
  }

  const reply = await postJson(
    `${r.baseUrl}/chat/completions`,
    r.headers,
    body,
    fetchFn,
  );
  return attempt(fmsg("Extract content"), async () => extractContent(reply));
};

function extractContent(body: unknown): string {
  const fmsg = (...m: (string | Trace)[]) => `[extractContent] ${m.join("; ")}`;
  const trc = Trace.new();
  trc.push("body", body);
  assert(typeof body === "object" && body !== null, fmsg("Not an object", trc));
  const choices: unknown = "choices" in body ? body.choices : undefined;
  assert(Array.isArray(choices) && choices.length > 0, fmsg("No choices", trc));

  const first: unknown = choices[0];
  assert(typeof first === "object" && first !== null, fmsg("Bad choice", trc));
  const message: unknown = "message" in first ? first.message : undefined;
  assert(
    typeof message === "object" && message !== null,
    fmsg("No message", trc),
  );
  const content: unknown = "content" in message ? message.content : undefined;
  assert(
    typeof content === "string" && content.trim() !== "",
    fmsg("Empty content", trc),
  );
  return content;
}
