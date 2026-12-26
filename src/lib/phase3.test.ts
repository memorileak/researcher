import assert from "node:assert/strict";
import {test} from "node:test";
import {errmsgMatches} from "../node/testUtil.js";
import {Config} from "../struct/Config.js";
import {Finding} from "../struct/Finding.js";
import type {ChatMessage} from "./llm.js";
import {batchByBudget, reduceToReport} from "./mapReduce.js";
import {
  buildFinalReportPrompt,
  buildPartialReportPrompt,
  findingToItem,
  reportQuestions,
  type ReportItem,
} from "./prompt.js";
import {renderSources} from "./sources.js";
import {
  countWords,
  estimateTokens,
  inputBudget,
  PROMPT_OVERHEAD_TOKENS,
} from "./tokens.js";

function words(n: number): string {
  return Array.from({length: n}, () => "w").join(" ");
}

function note(text: string, root = "r"): ReportItem {
  return {root, text};
}

// ---- tokens ----
test("countWords handles spaces, newlines and empty input", () => {
  assert.equal(countWords(""), 0);
  assert.equal(countWords("   \n "), 0);
  assert.equal(countWords("a  b\nc\t d"), 4);
});

test("estimateTokens is ceil(words * 1.5)", () => {
  assert.equal(estimateTokens(""), 0);
  assert.equal(estimateTokens("a"), 2);
  assert.equal(estimateTokens(words(10)), 15);
});

test("inputBudget subtracts output tokens and overhead", () => {
  assert.equal(inputBudget(10000, 1000), 10000 - 1500 - PROMPT_OVERHEAD_TOKENS);
});

test("inputBudget fails when the context is too small", () => {
  assert.throws(() => inputBudget(2500, 1000), /too small/);
  assert.throws(() => inputBudget(2500 - 1, 1000), /too small/);
});

// ---- batching ----
test("batchByBudget packs in order within the budget", () => {
  const items = [words(10), words(10), words(10)].map((t) => note(t)); // 15 tokens each
  assert.deepEqual(
    batchByBudget(items, 30).map((b) => b.length),
    [2, 1],
  );
  assert.deepEqual(
    batchByBudget(items, 100).map((b) => b.length),
    [3],
  );
  assert.deepEqual(batchByBudget([], 10), []);
});

test("batchByBudget fails on an oversized item", () => {
  assert.throws(() => batchByBudget([note(words(100))], 50), /exceeds budget/);
});

// ---- reduceToReport ----
function fakeChat(reply: (prompt: string) => string) {
  const prompts: string[] = [];
  const chat = async (messages: ChatMessage[]) => {
    const prompt = messages[0]?.content ?? "";
    prompts.push(prompt);
    return reply(prompt);
  };
  return {chat, prompts};
}

test("reduceToReport makes exactly one call when notes fit", async () => {
  const {chat, prompts} = fakeChat(() => "REPORT");
  const out = await reduceToReport({
    questions: ["r"],
    items: [note(words(10)), note(words(10))],
    budget: 100,
    maxWords: 777,
    chat,
  });
  assert.equal(out, "REPORT");
  assert.equal(prompts.length, 1);
  assert.match(prompts[0] ?? "", /at most 777 words/);
  assert.match(prompts[0] ?? "", /writing a research report/);
});

test("reduceToReport maps batches then merges when notes do not fit", async () => {
  const {chat, prompts} = fakeChat((p) =>
    p.includes("condensing") ? "short" : "FINAL",
  );
  const out = await reduceToReport({
    questions: ["r"],
    items: [note(words(10)), note(words(10)), note(words(10))], // 45 tokens > budget 30
    budget: 30,
    maxWords: 50,
    chat,
  });
  assert.equal(out, "FINAL");
  assert.equal(prompts.length, 3); // 2 maps + 1 final
  assert.match(prompts[0] ?? "", /condensing/);
  assert.match(prompts[1] ?? "", /condensing/);
  assert.match(prompts[2] ?? "", /writing a research report/);
  assert.match(prompts[2] ?? "", /short\n\nshort/);
});

test("reduceToReport repeats the map round until the partials fit", async () => {
  const {chat, prompts} = fakeChat((p) =>
    p.includes("condensing") ? words(8) : "FINAL",
  );
  const items = Array.from({length: 6}, () => note(words(10))); // 90 tokens
  const out = await reduceToReport({
    questions: ["r"],
    items,
    budget: 30,
    maxWords: 50,
    chat,
  });
  assert.equal(out, "FINAL");
  // round 1: 3 batches -> 3 partials (36 tokens > 30), round 2: 2 batches, then final
  assert.equal(prompts.filter((p) => p.includes("condensing")).length, 5);
  assert.equal(
    prompts.filter((p) => p.includes("writing a research")).length,
    1,
  );
});

test("reduceToReport fails loudly when a map round does not shrink", async () => {
  const {chat} = fakeChat((p) =>
    p.includes("condensing") ? words(100) : "FINAL",
  );
  await assert.rejects(
    () =>
      reduceToReport({
        questions: ["r"],
        items: [note(words(10)), note(words(10)), note(words(10))],
        budget: 30,
        maxWords: 50,
        chat,
      }),
    /did not shrink/,
  );
});

test("reduceToReport fails on empty input and oversized items", async () => {
  const {chat} = fakeChat(() => "x");
  await assert.rejects(
    () =>
      reduceToReport({
        questions: [],
        items: [],
        budget: 10,
        maxWords: 5,
        chat,
      }),
    /Nothing to report/,
  );
  await assert.rejects(
    () =>
      reduceToReport({
        questions: ["r"],
        items: [note(words(100))],
        budget: 50,
        maxWords: 5,
        chat,
      }),
    /exceeds budget/,
  );
});

test("reduceToReport propagates LLM errors with context", async () => {
  const chat = async () => {
    throw new Error("boom");
  };
  await assert.rejects(
    () =>
      reduceToReport({
        questions: ["r"],
        items: [note("a")],
        budget: 100,
        maxWords: 5,
        chat,
      }),
    errmsgMatches(/boom.*Final call/s),
  );
});

// ---- sources ----
function finding(query: string, urls: [string, string][]): Finding {
  return Finding.parse({
    query,
    parentQuery: "",
    rootQuery: query,
    summary: "s",
    background: "",
    results: urls.map(([title, url]) => ({title, url, snippets: []})),
    recommendedQueries: [],
  });
}

test("renderSources groups by finding in order and repeats shared URLs", () => {
  const out = renderSources([
    finding("q1", [
      ["A", "https://a"],
      ["B", "https://b"],
    ]),
    finding("q2", [["A", "https://a"]]),
    finding("q3", []),
  ]);
  assert.equal(
    out,
    [
      "## Sources",
      "### q1\n- [A](https://a)\n- [B](https://b)",
      "### q2\n- [A](https://a)",
      "### q3\n- (no sources)",
    ].join("\n\n"),
  );
});

test("renderSources escapes brackets and flattens titles", () => {
  const out = renderSources([
    finding("q", [
      ["a [x]\n b", "https://a"],
      ["", "https://b"],
    ]),
  ]);
  assert.match(out, /- \[a \\\[x\\\] b\]\(https:\/\/a\)/);
  assert.match(out, /- \[\(untitled\)\]\(https:\/\/b\)/);
});

test("findingToItem renders query heading and summary", () => {
  assert.deepEqual(findingToItem(finding("q", [])), {
    root: "q",
    text: "### q\ns",
  });
});

test("findingToItem labels background only when present", () => {
  const f = Finding.parse({
    query: "q",
    parentQuery: "",
    rootQuery: "q",
    summary: "S",
    background: "B",
    results: [],
    recommendedQueries: [],
  });
  assert.equal(
    findingToItem(f).text,
    "### q\nS\n\nBackground (model knowledge, not sourced):\nB",
  );
  f.background = "";
  assert.equal(findingToItem(f).text, "### q\nS");
});

test("report prompts instruct labelled background passages", async () => {
  const {chat, prompts} = fakeChat((p) =>
    p.includes("condensing") ? "short" : "FINAL",
  );
  await reduceToReport({
    questions: ["r"],
    items: [note(words(10)), note(words(10)), note(words(10))],
    budget: 30,
    maxWords: 50,
    chat,
  });
  for (const p of prompts) {
    assert.match(p, /Background \(model knowledge, not sourced\):/);
  }
});

test("default search budget needs LLM_CONTEXT_TOKENS of 34818", () => {
  const c = Config.parse({});
  assert.equal(
    (c.maxContextTokens ?? 0) +
      Math.ceil(1.5 * (c.maxSummaryWords ?? 0)) +
      1000,
    34818,
  );
});

// ---- report anchoring ----
function twoRoots(): ReportItem[] {
  return [
    note("### a1\nA one", "QA"),
    note("### b1\nB one", "QB"),
    note("### a2\nA two", "QA"),
  ];
}

test("reportQuestions lists roots in first-appearance order without duplicates", () => {
  const f = (query: string, rootQuery: string) =>
    Finding.parse({
      query,
      parentQuery: "",
      rootQuery,
      summary: "s",
      background: "",
      results: [],
      recommendedQueries: [],
    });
  assert.deepEqual(
    reportQuestions([f("a1", "QA"), f("b1", "QB"), f("a2", "QA")]),
    ["QA", "QB"],
  );
});

test("final prompt with one root answers that question directly", () => {
  const p = buildFinalReportPrompt({
    questions: ["QA"],
    items: [note("### a1\nA one", "QA")],
    maxWords: 99,
  });
  assert.match(p, /Original question:\n<original_questions>\n1\. QA/);
  assert.match(p, /answers the original question above/);
  assert.doesNotMatch(p, /one top-level section per/);
  assert.match(p, /## Notes for the original question: QA\n\n### a1\nA one/);
  assert.match(p, /evidence is weak or missing/);
  assert.match(p, /at most 99 words/);
});

test("final prompt with several roots groups notes per root in order", () => {
  const p = buildFinalReportPrompt({
    questions: ["QA", "QB"],
    items: twoRoots(),
    maxWords: 50,
  });
  assert.match(p, /Original questions:\n<original_questions>\n1\. QA\n2\. QB/);
  assert.match(p, /one top-level section per original question/);
  const a = p.indexOf("## Notes for the original question: QA");
  const b = p.indexOf("## Notes for the original question: QB");
  assert.ok(a > 0 && b > a);
  assert.match(p, /### a1\nA one\n\n### a2\nA two/);
  assert.ok(p.indexOf("### b1") > p.indexOf("### a2"));
});

test("partial prompt keeps the original-question framing", () => {
  const p = buildPartialReportPrompt({
    questions: ["QA", "QB"],
    items: twoRoots(),
    maxWords: 50,
  });
  assert.match(p, /condensing/);
  assert.match(p, /Original questions:\n<original_questions>\n1\. QA\n2\. QB/);
  assert.match(p, /## Notes for the original question: QB/);
  assert.match(p, /under the original question it serves/);
});

test("map-reduce keeps the questions in every prompt and frames partials", async () => {
  const {chat, prompts} = fakeChat((p) =>
    p.includes("condensing") ? "short" : "FINAL",
  );
  await reduceToReport({
    questions: ["QA", "QB"],
    items: twoRoots().map((i) => ({...i, text: i.text + " " + words(10)})),
    budget: 30,
    maxWords: 50,
    chat,
  });
  assert.ok(prompts.length >= 3);
  for (const p of prompts) {
    assert.match(
      p,
      /Original questions:\n<original_questions>\n1\. QA\n2\. QB/,
    );
  }
  const last = prompts[prompts.length - 1] ?? "";
  assert.match(last, /writing a research report/);
  assert.match(last, /## Condensed notes from earlier parts\n\nshort/);
});
