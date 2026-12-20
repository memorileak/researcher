import {assert, attempt, str, Trace} from "unhappy";
import type {FetchFn} from "../../struct/Shared.js";
import type {ChatRequest} from "./types.js";

const BODY_EXCERPT = 300;

export type ValidReq = {
  messages: NonNullable<ChatRequest["messages"]>;
  model: string;
  baseUrl: string;
  headers: Record<string, string>;
  maxOutputTokens: number | undefined;
};

export function validReq(
  req: ChatRequest,
  fmsg: (...m: string[]) => string,
): ValidReq {
  const {messages, model, baseUrl, headers, maxOutputTokens} = req;
  assert(messages !== undefined, fmsg("No messages"));
  assert(model !== undefined, fmsg("No model"));
  assert(baseUrl !== undefined, fmsg("No base url"));
  assert(headers !== undefined, fmsg("No headers"));
  return {messages, model, baseUrl, headers, maxOutputTokens};
}

export async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  fetchFn: FetchFn,
): Promise<unknown> {
  const fmsg = (...m: (string | Trace)[]) => `[postJson] ${m.join("; ")}`;
  const trc = Trace.new();
  trc.push("url", url);
  return attempt<unknown>(fmsg("Request", trc), async () => {
    const res = await fetchFn(url, {
      method: "POST",
      headers: {"Content-Type": "application/json", ...headers},
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      assert(
        false,
        fmsg(`HTTP ${str(res.status)}`, text.slice(0, BODY_EXCERPT)),
      );
    }
    return res.json();
  });
}
