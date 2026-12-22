import assert from "node:assert/strict";
import {test} from "node:test";
import {Env} from "../../struct/Env.js";
import type {FetchFn} from "../../struct/Shared.js";
import {chat} from "../llm.js";
import {ChatRequest} from "./types.js";

const base = {
  BRAVE_API_KEY: "b",
  LLM_API_KEY: "sekret",
  LLM_MODEL: "m",
  LLM_CONTEXT_TOKENS: "8000",
};
const msgs = [
  {role: "system" as const, content: "sys"},
  {role: "user" as const, content: "hi"},
];

type Seen = {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
};

function stub(reply: unknown, status = 200) {
  const seen: Seen[] = [];
  const fetchFn: FetchFn = async (url, init) => {
    const body: unknown = JSON.parse(String(init?.body));
    seen.push({
      url: String(url),
      headers: Object.fromEntries(Object.entries(init?.headers ?? {})),
      body:
        typeof body === "object" && body !== null
          ? Object.fromEntries(Object.entries(body))
          : {},
    });
    return new Response(
      typeof reply === "string" ? reply : JSON.stringify(reply),
      {status},
    );
  };
  return {seen, fetchFn};
}

const chatReply = {choices: [{message: {content: "ok"}}]};

test("Env: defaults, invalid values", () => {
  const e = Env.parse(base);
  assert.equal(e.llmProvider, "openai");
  assert.equal(e.llmApiStyle, "chat");
  assert.deepEqual(e.llmExtraHeaders, {});
  assert.throws(
    () => Env.parse({...base, LLM_PROVIDER: "nope"}),
    /valid: openai, openrouter, anthropic, ghcp/,
  );
  assert.throws(
    () => Env.parse({...base, LLM_API_STYLE: "x"}),
    /LLM_API_STYLE/,
  );
  assert.throws(
    () =>
      Env.parse({
        ...base,
        LLM_PROVIDER: "anthropic",
        LLM_API_STYLE: "responses",
      }),
    /not supported/,
  );
  assert.throws(
    () => Env.parse({...base, LLM_MAX_OUTPUT_TOKENS: "0"}),
    /LLM_MAX_OUTPUT_TOKENS/,
  );
  assert.throws(
    () => Env.parse({...base, LLM_EXTRA_HEADERS: "{bad"}),
    /LLM_EXTRA_HEADERS/,
  );
  assert.throws(
    () => Env.parse({...base, LLM_EXTRA_HEADERS: "[1]"}),
    /Not an object/,
  );
  assert.throws(
    () => Env.parse({...base, LLM_EXTRA_HEADERS: '{"a":1}'}),
    /strings/,
  );
});

test("openrouter posts chat to its base url", async () => {
  const {seen, fetchFn} = stub(chatReply);
  const env = Env.parse({...base, LLM_PROVIDER: "openrouter"});
  assert.equal(await chat(env, msgs, fetchFn), "ok");
  assert.equal(seen[0]?.url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(seen[0]?.headers["Authorization"], "Bearer sekret");
});

test("extra headers override preset values case-insensitively and add new ones", async () => {
  const {seen, fetchFn} = stub(chatReply);
  const env = Env.parse({
    ...base,
    LLM_EXTRA_HEADERS: '{"authorization":"Bearer other","X-A":"1"}',
  });
  await chat(env, msgs, fetchFn);
  assert.deepEqual(seen[0]?.headers, {
    "Content-Type": "application/json",
    "authorization": "Bearer other",
    "X-A": "1",
  });
});

test("anthropic: x-api-key, system split, max_tokens, text blocks", async () => {
  const {seen, fetchFn} = stub({
    content: [
      {type: "text", text: "a"},
      {type: "tool", x: 1},
      {type: "text", text: "b"},
    ],
  });
  const env = Env.parse({...base, LLM_PROVIDER: "anthropic"});
  assert.equal(await chat(env, msgs, fetchFn), "ab");
  const s = seen[0];
  assert.equal(s?.url, "https://api.anthropic.com/v1/messages");
  assert.equal(s?.headers["x-api-key"], "sekret");
  assert.equal(s?.headers["anthropic-version"], "2023-06-01");
  assert.equal(s?.headers["Authorization"], undefined);
  assert.equal(s?.body["system"], "sys");
  assert.equal(s?.body["max_tokens"], 16384);
  assert.deepEqual(s?.body["messages"], [{role: "user", content: "hi"}]);
});

test("anthropic honours LLM_MAX_OUTPUT_TOKENS", async () => {
  const {seen, fetchFn} = stub({content: [{type: "text", text: "a"}]});
  const env = Env.parse({
    ...base,
    LLM_PROVIDER: "anthropic",
    LLM_MAX_OUTPUT_TOKENS: "500",
  });
  await chat(env, msgs, fetchFn);
  assert.equal(seen[0]?.body["max_tokens"], 500);
});

test("ghcp: four Copilot headers plus bearer; responses style posts /responses", async () => {
  const reply = {
    output: [
      {type: "reasoning"},
      {type: "message", content: [{type: "output_text", text: "hello"}]},
    ],
  };
  const {seen, fetchFn} = stub(reply);
  const env = Env.parse({
    ...base,
    LLM_PROVIDER: "ghcp",
    LLM_API_STYLE: "responses",
  });
  assert.equal(await chat(env, msgs, fetchFn), "hello");
  const s = seen[0];
  assert.equal(s?.url, "https://api.githubcopilot.com/responses");
  assert.equal(s?.headers["Authorization"], "Bearer sekret");
  assert.equal(s?.headers["User-Agent"], "GithubCopilot/1.388.0");
  assert.equal(s?.headers["Editor-Plugin-Version"], "copilot/1.388.0");
  assert.equal(s?.headers["Editor-Version"], "vscode/1.151.1");
  assert.equal(s?.headers["Copilot-Integration-Id"], "vscode-chat");
  assert.deepEqual(s?.body["input"], msgs);
});

test("ghcp defaults to chat", async () => {
  const {seen, fetchFn} = stub(chatReply);
  await chat(Env.parse({...base, LLM_PROVIDER: "ghcp"}), msgs, fetchFn);
  assert.equal(seen[0]?.url, "https://api.githubcopilot.com/chat/completions");
});

test("failures include status and body, never header values", async () => {
  for (const provider of ["openai", "anthropic", "ghcp"]) {
    const {fetchFn} = stub("boom", 500);
    const env = Env.parse({...base, LLM_PROVIDER: provider});
    await assert.rejects(
      () => chat(env, msgs, fetchFn),
      (e: Error) =>
        /HTTP 500/.test(e.message) &&
        /boom/.test(e.message) &&
        !/sekret/.test(e.message),
    );
  }
});

test("empty replies are errors", async () => {
  const cases: [string, string, unknown, RegExp][] = [
    ["anthropic", "chat", {content: []}, /Empty content/],
    ["openai", "responses", {output: []}, /Empty content/],
    ["openai", "responses", {}, /No output/],
  ];
  for (const [provider, style, reply, re] of cases) {
    const {fetchFn} = stub(reply);
    const env = Env.parse({
      ...base,
      LLM_PROVIDER: provider,
      LLM_API_STYLE: style,
    });
    await assert.rejects(() => chat(env, msgs, fetchFn), re);
  }
});

test("Env.new and ChatRequest.new are zero-valued; unset max output is 0", () => {
  assert.equal(Env.new().braveApiKey, "");
  assert.equal(Env.new().llmContextTokens, 0);
  assert.deepEqual(Env.new().llmExtraHeaders, {});
  assert.equal(Env.parse(base).llmMaxOutputTokens, 0);
  assert.equal(
    Env.parse({...base, LLM_MAX_OUTPUT_TOKENS: "50"}).llmMaxOutputTokens,
    50,
  );
  const r = ChatRequest.new();
  assert.deepEqual(
    {...r},
    {messages: [], model: "", baseUrl: "", headers: {}, maxOutputTokens: 0},
  );
});

test("chat rejects an unparsed Env", async () => {
  const fetchFn: FetchFn = async () => {
    throw new Error("must not be called");
  };
  await assert.rejects(() => chat(Env.new(), msgs, fetchFn), /No LLM API key/);
});
