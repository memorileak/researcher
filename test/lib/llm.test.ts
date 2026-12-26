import assert from "node:assert/strict";
import {test} from "node:test";
import {chat} from "../../src/lib/llm.js";
import {env, json} from "../test-util.js";

test("chat posts to chat/completions and returns the content", async () => {
  let seen: {url: string; auth: string | null; body: unknown} | undefined;
  const fetchFn: typeof fetch = async (input, init) => {
    seen = {
      url: String(input),
      auth: new Headers(init?.headers).get("Authorization"),
      body: JSON.parse(String(init?.body)),
    };
    return json({choices: [{message: {content: "hi"}}]});
  };
  const out = await chat(env, [{role: "user", content: "yo"}], fetchFn);
  assert.equal(out, "hi");
  assert.equal(seen?.url, "http://llm/v1/chat/completions");
  assert.equal(seen?.auth, "Bearer llm-secret");
  assert.deepEqual(seen?.body, {
    model: "m",
    messages: [{role: "user", content: "yo"}],
  });
});

test("chat fails on HTTP 429, empty choices, empty content; never leaks the key", async () => {
  const msgs = [{role: "user" as const, content: "x"}];
  const f429: typeof fetch = async () => json({}, 429);
  await assert.rejects(
    () => chat(env, msgs, f429),
    (e: Error) => /HTTP 429/.test(e.message) && !/llm-secret/.test(e.message),
  );
  const none: typeof fetch = async () => json({choices: []});
  await assert.rejects(() => chat(env, msgs, none), /No choices/);
  const empty: typeof fetch = async () =>
    json({choices: [{message: {content: " "}}]});
  await assert.rejects(() => chat(env, msgs, empty), /Empty content/);
});
