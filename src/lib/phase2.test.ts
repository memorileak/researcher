import assert from "node:assert/strict";
import {test} from "node:test";
import {Command} from "../struct/Command.js";
import {Config} from "../struct/Config.js";
import {Env} from "../struct/Env.js";
import {QueueItem} from "../struct/QueueItem.js";
import {SearchResult} from "../struct/SearchResult.js";
import {braveSearch} from "./brave.js";
import {chat} from "./llm.js";
import {buildSummaryPrompt, parseSummaryResponse, toFinding} from "./prompt.js";
import {
  parseReviewFile,
  renderReviewFile,
  reviewMessage,
  waitForDone,
} from "./review.js";

const env = Env.parse({
  BRAVE_API_KEY: "brave-secret",
  LLM_API_KEY: "llm-secret",
  LLM_MODEL: "m",
  LLM_CONTEXT_TOKENS: "8000",
  LLM_BASE_URL: "http://llm/v1",
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {status});
}

// ---- Command ----
test("Command: new with repeated --query, slug and params", () => {
  const c = Command.parse([
    "new",
    "--query",
    "a",
    "--query",
    " b ",
    "--slug",
    "s",
    "--search-top-k",
    "3",
  ]);
  assert.equal(c.kind, "new");
  assert.deepEqual(c.queries, ["a", "b"]);
  assert.equal(c.slug, "s");
  assert.deepEqual(c.overrides, {searchTopK: 3});
});

test("Command: resume takes a slug and param overrides", () => {
  const c = Command.parse(["resume", "my-slug", "--max-summary-words", "100"]);
  assert.equal(c.kind, "resume");
  assert.equal(c.slug, "my-slug");
  assert.deepEqual(c.overrides, {maxSummaryWords: 100});
});

test("Command: rejects bad input", () => {
  const bad: string[][] = [
    [],
    ["nope"],
    ["new"],
    ["new", "--query", " "],
    ["new", "--query", "a", "extra"],
    ["new", "--query", "a", "--unknown", "1"],
    ["resume"],
    ["resume", "a", "b"],
    ["resume", "a", "--query", "x"],
    ["resume", "a", "--slug", "x"],
  ];
  for (const argv of bad) {
    assert.throws(() => Command.parse(argv), Error, argv.join(" "));
  }
  assert.throws(() => Command.parse("x"), /not a string array/);
});

test("Command: non-numeric param becomes a Config error", () => {
  const c = Command.parse(["new", "--query", "a", "--search-top-k", "abc"]);
  assert.throws(() => Config.parse(c.overrides), /searchTopK/);
});

// ---- Brave ----
test("braveSearch builds the request and maps results", async () => {
  let seen: {url: string; token: string | null} | undefined;
  const fetchFn: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    seen = {url: String(input), token: headers.get("X-Subscription-Token")};
    return json({
      web: {
        results: [
          {title: "t1", url: "https://a", description: "d1"},
          {title: "t2", url: "https://b", description: "d2"},
          {title: "t3", url: "https://c", description: "d3"},
        ],
      },
    });
  };
  const out = await braveSearch(env, "hello world", 2, fetchFn);
  assert.equal(out.length, 2);
  assert.equal(out[0]?.url, "https://a");
  assert.match(seen?.url ?? "", /q=hello\+world/);
  assert.match(seen?.url ?? "", /count=2/);
  assert.equal(seen?.token, "brave-secret");
});

test("braveSearch caps count at 20 and returns [] without web", async () => {
  let url = "";
  const fetchFn: typeof fetch = async (input) => {
    url = String(input);
    return json({});
  };
  assert.deepEqual(await braveSearch(env, "q", 50, fetchFn), []);
  assert.match(url, /count=20/);
});

test("braveSearch fails on HTTP errors and malformed bodies, without the key", async () => {
  const http500: typeof fetch = async () => json({}, 500);
  await assert.rejects(
    () => braveSearch(env, "q", 5, http500),
    (e: Error) => /HTTP 500/.test(e.message) && !/brave-secret/.test(e.message),
  );
  const bad: typeof fetch = async () => json({web: {results: "x"}});
  await assert.rejects(() => braveSearch(env, "q", 5, bad), /Parse response/);
  const badItem: typeof fetch = async () => json({web: {results: [{}]}});
  await assert.rejects(
    () => braveSearch(env, "q", 5, badItem),
    /Parse response/,
  );
});

// ---- LLM ----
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

// ---- Prompt ----
function item(parentQuery: string, parentSummary: string): QueueItem {
  return QueueItem.parse({query: "cur", parentQuery, parentSummary});
}
const results = [
  SearchResult.parse({title: "T1", url: "https://u1", description: "D1"}),
];

test("buildSummaryPrompt: first query omits the parent section", () => {
  const p = buildSummaryPrompt({
    item: item("", ""),
    results,
    explored: ["cur", "other"],
    config: Config.defaults(),
  });
  assert.doesNotMatch(p, /Parent query/);
  assert.match(p, /no parent/);
  assert.match(p, /Current query: cur/);
  assert.match(p, /1\. T1\n {3}URL: https:\/\/u1/);
  assert.match(p, /- other/);
  assert.match(p, /at most 500 words/);
  assert.match(p, /at most 5 items/);
});

test("buildSummaryPrompt: includes the parent query and summary", () => {
  const p = buildSummaryPrompt({
    item: item("par", "par summary"),
    results: [],
    explored: [],
    config: Config.parse({maxSummaryWords: 50}),
  });
  assert.match(p, /Parent query: par/);
  assert.match(p, /par summary/);
  assert.match(p, /\(no results\)/);
  assert.match(p, /\(none\)/);
  assert.match(p, /at most 50 words/);
});

test("parseSummaryResponse handles plain and fenced JSON", () => {
  const body = '{"summary":" S ","recommendedQueries":[" a ","","b"]}';
  const expected = {summary: "S", recommendedQueries: ["a", "b"]};
  assert.deepEqual(parseSummaryResponse(body), expected);
  assert.deepEqual(
    parseSummaryResponse("```json\n" + body + "\n```"),
    expected,
  );
});

test("parseSummaryResponse rejects non-JSON and wrong shapes", () => {
  assert.throws(() => parseSummaryResponse("nope"), /Parse JSON/);
  assert.throws(
    () => parseSummaryResponse('{"summary":"","recommendedQueries":[]}'),
    /Invalid summary/,
  );
  assert.throws(
    () => parseSummaryResponse('{"summary":"s","recommendedQueries":"x"}'),
    /Invalid recommendedQueries/,
  );
});

test("toFinding assembles a Finding", () => {
  const f = toFinding(item("p", "ps"), results, {
    summary: "s",
    recommendedQueries: ["a"],
  });
  assert.equal(f.query, "cur");
  assert.equal(f.parentQuery, "p");
  assert.equal(f.results?.length, 1);
});

// ---- Review file ----
test("renderReviewFile then parseReviewFile returns the recommended list", () => {
  const text = renderReviewFile(["r1", "r2"], ["e1"]);
  assert.match(text, /^# The following are the recommended queries/);
  assert.match(text, /# - e1/);
  assert.deepEqual(parseReviewFile(text), ["r1", "r2"]);
});

test("renderReviewFile keeps multi-line queries on one comment line", () => {
  const text = renderReviewFile([], ["a\nb"]);
  assert.match(text, /# - a b/);
  assert.deepEqual(parseReviewFile(text), []);
});

test("parseReviewFile ignores comments and blanks, trims, honors edits", () => {
  const text = "# c\n\n  keep me  \r\n   # indented comment\nsecond\n";
  assert.deepEqual(parseReviewFile(text), ["keep me", "second"]);
  assert.deepEqual(parseReviewFile("# only\n\n"), []);
});

test("reviewMessage follows the spec wording", () => {
  const m = reviewMessage("data/x/next-queries.txt", ["a", "b"]);
  assert.match(m, /1\. a\n2\. b/);
  assert.match(m, /`data\/x\/next-queries.txt`/);
  assert.match(m, /type 'done' here/);
});

test("waitForDone loops until done, case-insensitive and trimmed", async () => {
  const answers = ["nope", "", " Done "];
  const prompts: string[] = [];
  const ask = async (p: string) => {
    prompts.push(p);
    return answers.shift() ?? "";
  };
  await waitForDone(ask, "msg");
  assert.equal(prompts.length, 3);
  assert.equal(prompts[0], "msg");
});
