import {assert, attempt, str, Trace} from "unhappy";
import type {Env} from "../struct/Env.js";
import type {FetchFn} from "../struct/Shared.js";

export type ChatMessage = {role: "system" | "user"; content: string};
export type ChatFn = (messages: ChatMessage[]) => Promise<string>;

export function makeChat(env: Env, fetchFn: FetchFn): ChatFn {
  return (messages) => chat(env, messages, fetchFn);
}

export async function chat(
  env: Env,
  messages: ChatMessage[],
  fetchFn: FetchFn,
): Promise<string> {
  const fmsg = (...m: (string | Trace)[]) => `[chat] ${m.join("; ")}`;
  const trc = Trace.new();
  assert(env.llmApiKey !== undefined, fmsg("No LLM API key", trc));
  assert(env.llmBaseUrl !== undefined, fmsg("No LLM base url", trc));
  assert(env.llmModel !== undefined, fmsg("No LLM model", trc));
  const {llmApiKey, llmBaseUrl, llmModel} = env;
  trc.pushEntries({baseUrl: llmBaseUrl, model: llmModel});

  const body = await attempt<unknown>(fmsg("Request", trc), async () => {
    const res = await fetchFn(`${llmBaseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${llmApiKey}`,
      },
      body: JSON.stringify({model: llmModel, messages}),
    });
    assert(res.ok, fmsg(`HTTP ${str(res.status)}`));
    return res.json();
  });
  return attempt(fmsg("Extract content", trc), async () =>
    extractContent(body),
  );
}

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
