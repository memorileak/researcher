import assert from "node:assert/strict";
import {test} from "node:test";
import {Command, USAGE} from "../struct/Command.js";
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
  truncateWords,
  type ReviewView,
  waitForReview,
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
const limits = {topK: 2, maxContextTokens: 2048};

test("braveSearch builds the LLM Context request and maps results", async () => {
  let seen: {url: string; token: string | null} | undefined;
  const fetchFn: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    seen = {url: String(input), token: headers.get("X-Subscription-Token")};
    return json({
      grounding: {
        generic: [
          {title: "t1", url: "https://a", snippets: ["s1", "s2"]},
          {title: "t2", url: "https://b", snippets: ["s3"]},
        ],
        poi: null,
        map: [],
      },
      sources: {},
    });
  };
  const out = await braveSearch(env, "hello world", limits, fetchFn);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0]?.snippets, ["s1", "s2"]);
  const u = new URL(seen?.url ?? "");
  assert.equal(u.pathname, "/res/v1/llm/context");
  assert.deepEqual([...u.searchParams.keys()].sort(), [
    "maximum_number_of_tokens",
    "maximum_number_of_urls",
    "q",
  ]);
  assert.equal(u.searchParams.get("q"), "hello world");
  assert.equal(u.searchParams.get("maximum_number_of_urls"), "2");
  assert.equal(u.searchParams.get("maximum_number_of_tokens"), "2048");
  assert.equal(seen?.token, "brave-secret");
});

test("braveSearch returns [] for an empty generic list on 200", async () => {
  const fetchFn: typeof fetch = async () => json({grounding: {generic: []}});
  assert.deepEqual(await braveSearch(env, "q", limits, fetchFn), []);
});

test("braveSearch rejects over-long queries before calling", async () => {
  const never: typeof fetch = async () => {
    throw new Error("called");
  };
  await assert.rejects(
    () => braveSearch(env, "x".repeat(601), limits, never),
    /too long/,
  );
  await assert.rejects(
    () => braveSearch(env, "w ".repeat(76), limits, never),
    /too many words/,
  );
});

test("braveSearch fails on HTTP errors and malformed bodies, without the key", async () => {
  for (const status of [422, 429, 500]) {
    const f: typeof fetch = async () => json({error: "nope"}, status);
    await assert.rejects(
      () => braveSearch(env, "q", limits, f),
      (e: Error) =>
        e.message.includes(`HTTP ${status}`) &&
        e.message.includes("nope") &&
        !/brave-secret/.test(e.message),
    );
  }
  const noGrounding: typeof fetch = async () => json({});
  await assert.rejects(
    () => braveSearch(env, "q", limits, noGrounding),
    /Parse response/,
  );
  const badItem: typeof fetch = async () => json({grounding: {generic: [{}]}});
  await assert.rejects(
    () => braveSearch(env, "q", limits, badItem),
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
  SearchResult.parse({title: "T1", url: "https://u1", snippets: ["D1"]}),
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
  assert.match(p, /at most 700 words/);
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
  const body =
    '{"summary":" S ","background":" B ","recommendedQueries":[" a ","","b"]}';
  const expected = {
    summary: "S",
    background: "B",
    recommendedQueries: ["a", "b"],
  };
  assert.deepEqual(parseSummaryResponse(body, true), expected);
  assert.deepEqual(
    parseSummaryResponse("```json\n" + body + "\n```", true),
    expected,
  );
});

test("parseSummaryResponse requires background only when enriching", () => {
  const body = '{"summary":"s","recommendedQueries":[]}';
  assert.throws(() => parseSummaryResponse(body, true), /Invalid background/);
  assert.equal(parseSummaryResponse(body, false).background, "");
});

test("parseSummaryResponse rejects non-JSON and wrong shapes", () => {
  assert.throws(() => parseSummaryResponse("nope", false), /Parse JSON/);
  assert.throws(
    () => parseSummaryResponse('{"summary":"","recommendedQueries":[]}', false),
    /Invalid summary/,
  );
  assert.throws(
    () =>
      parseSummaryResponse('{"summary":"s","recommendedQueries":"x"}', false),
    /Invalid recommendedQueries/,
  );
});

test("toFinding assembles a Finding", () => {
  const f = toFinding(item("p", "ps"), results, {
    summary: "s",
    background: "b",
    recommendedQueries: ["a"],
  });
  assert.equal(f.query, "cur");
  assert.equal(f.parentQuery, "p");
  assert.equal(f.results?.length, 1);
});

// ---- Review file ----
function view(over: Partial<ReviewView>): ReviewView {
  return {
    file: "f",
    query: "cur",
    summary: "sum",
    background: "bg",
    recommended: [],
    explored: [],
    ...over,
  };
}

test("renderReviewFile then parseReviewFile returns the recommended list", () => {
  const text = renderReviewFile(
    view({recommended: ["r1", "r2"], explored: ["e1"]}),
  );
  assert.match(
    text,
    /^# Current query: cur\n#\n# Summary:\n# sum\n#\n# Background:\n# bg\n#\n# The following are the recommended queries/,
  );
  assert.match(text, /# - e1/);
  assert.deepEqual(parseReviewFile(text), ["r1", "r2"]);
});

test("renderReviewFile keeps multi-line queries on one comment line", () => {
  const text = renderReviewFile(view({explored: ["a\nb"]}));
  assert.match(text, /# - a b/);
  assert.deepEqual(parseReviewFile(text), []);
});

test("parseReviewFile ignores comments and blanks, trims, honors edits", () => {
  const text = "# c\n\n  keep me  \r\n   # indented comment\nsecond\n";
  assert.deepEqual(parseReviewFile(text), ["keep me", "second"]);
  assert.deepEqual(parseReviewFile("# only\n\n"), []);
});

test("reviewMessage follows the spec wording", () => {
  const m = reviewMessage(
    view({file: "data/x/next-queries.conf", recommended: ["a", "b"]}),
  );
  assert.match(m, /1\. a\n2\. b/);
  assert.match(m, /`data\/x\/next-queries.conf`/);
  assert.match(m, /type 'done' here/);
});

test("waitForReview loops until a command, case-insensitive and trimmed", async () => {
  for (const [typed, expected] of [
    [" Done ", "done"],
    ["STOP", "stop"],
    [" end", "end"],
  ]) {
    const answers = ["nope", "", typed];
    const prompts: string[] = [];
    const ask = async (p: string) => {
      prompts.push(p);
      return answers.shift() ?? "";
    };
    assert.equal(await waitForReview(ask, "msg"), expected);
    assert.equal(prompts.length, 3);
    assert.equal(prompts[0], "msg");
    assert.match(prompts[1] ?? "", /'done'.*'stop'.*'end'/);
  }
});

test("reviewMessage lists stop and end", () => {
  const m = reviewMessage(view({}));
  assert.match(m, /'stop'/);
  assert.match(m, /'end'/);
});

test("buildSummaryPrompt: background instructions follow config.enrich", () => {
  const input = {item: item("", ""), results, explored: []};
  const on = buildSummaryPrompt({
    ...input,
    config: Config.parse({maxBackgroundWords: 80}),
  });
  assert.match(on, /"background": string/);
  assert.match(on, /background must be at most 80 words/);
  const off = buildSummaryPrompt({
    ...input,
    config: Config.parse({enrich: false}),
  });
  assert.doesNotMatch(off, /background/i);
});

test("Command: --enrich and --no-enrich become an enrich override", () => {
  const base = ["new", "--query", "a"];
  assert.deepEqual(Command.parse([...base, "--no-enrich"]).overrides, {
    enrich: false,
  });
  assert.deepEqual(Command.parse([...base, "--enrich"]).overrides, {
    enrich: true,
  });
  assert.deepEqual(
    Command.parse([...base, "--max-background-words", "50"]).overrides,
    {maxBackgroundWords: 50},
  );
  assert.throws(
    () => Command.parse([...base, "--enrich", "--no-enrich"]),
    /conflict/,
  );
  assert.equal(Config.parse({}).enrich, true);
  assert.throws(() => Config.parse({enrich: "no"}), /enrich/);
});

test("Command: --breadth-first is an override on new and fails on resume", () => {
  const base = ["new", "--query", "a"];
  assert.deepEqual(Command.parse(base).overrides, {});
  assert.deepEqual(Command.parse([...base, "--breadth-first"]).overrides, {
    breadthFirst: true,
  });
  assert.throws(
    () => Command.parse(["resume", "s", "--breadth-first"]),
    /breadth-first/,
  );
  assert.match(USAGE, /--breadth-first/);
});

test("truncateWords keeps 100 words or fewer and cuts longer text", () => {
  const w = (n: number) => Array.from({length: n}, (_, i) => `w${i}`).join(" ");
  assert.equal(truncateWords(w(100), 100), w(100));
  assert.equal(truncateWords(w(101), 100), `${w(100)} …`);
  assert.equal(truncateWords("a\n\nb c d", 2), "a\n\nb …");
});

test("reviewMessage shows query and truncated summary in separated sections", () => {
  const long = Array.from({length: 150}, (_, i) => `w${i}`).join(" ");
  const m = reviewMessage(
    view({query: "q1", summary: long, recommended: ["r"]}),
  );
  assert.match(m, /^Current query: q1\n\nSummary:\nw0 /);
  assert.match(
    m,
    /w99 …\n\nBackground:\nbg\n\nThe following are the recommended/,
  );
  assert.doesNotMatch(m, /w100/);
  assert.match(m, /1\. r\n\nPlease edit/);
  assert.match(m, /ignored\.\n\nOnce you are done/);
  assert.match(reviewMessage(view({})), /\(none\)\n\nPlease edit/);
});

test("renderReviewFile comments out the summary and never leaks it as a query", () => {
  const summary = "looks like a query\n\n# hash\nanother query";
  const text = renderReviewFile(
    view({query: "q\n2", summary, recommended: ["r1"]}),
  );
  assert.match(text, /^# Current query: q 2\n#\n# Summary:\n# looks like/);
  assert.match(
    text,
    /# looks like a query\n#\n# # hash\n# another query\n#\n#/,
  );
  assert.deepEqual(parseReviewFile(text), ["r1"]);
  assert.deepEqual(parseReviewFile(renderReviewFile(view({summary}))), []);
});
