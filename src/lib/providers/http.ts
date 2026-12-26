import {assert, attempt, tracer} from "unhappy";
import type {FnTraceAt} from "unhappy";
import type {FetchFn} from "../../struct/Shared.js";
import type {ChatRequest} from "./types.js";

const BODY_EXCERPT = 300;

export function validReq(req: ChatRequest, at: FnTraceAt): ChatRequest {
  assert(at("Check messages"), req.messages.length > 0, "No messages");
  assert(at("Check model"), req.model !== "", "No model");
  assert(at("Check base url"), req.baseUrl !== "", "No base url");
  return req;
}

export async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  fetchFn: FetchFn,
): Promise<unknown> {
  const {at} = tracer("postJson", {url});
  const init = {
    method: "POST",
    headers: {"Content-Type": "application/json", ...headers},
    body: JSON.stringify(body),
  };
  return attempt(at("Request"), () => fetchJson(url, init, fetchFn));
}

export async function fetchJson(
  url: string | URL,
  init: RequestInit,
  fetchFn: FetchFn,
): Promise<unknown> {
  const {at, note} = tracer("fetchJson", {url: String(url)});
  const res = await attempt(at("Fetch"), () => fetchFn(url, init));
  note({status: res.status});
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    assert(
      at("Check HTTP status"),
      false,
      `HTTP ${res.status}: ${text.slice(0, BODY_EXCERPT)}`,
    );
  }
  return attempt(at("Read JSON"), () => res.json());
}
