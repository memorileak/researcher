import assert from "node:assert/strict";
import {test} from "node:test";
import {Config} from "../struct/Config.js";
import {Finding} from "../struct/Finding.js";
import type {ChatMessage} from "./llm.js";
import {batchByBudget, reduceToReport} from "./mapReduce.js";
import {findingToItem} from "./prompt.js";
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
  const items = [words(10), words(10), words(10)]; // 15 tokens each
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
  assert.throws(() => batchByBudget([words(100)], 50), /exceeds budget/);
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
    items: [words(10), words(10)],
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
    items: [words(10), words(10), words(10)], // 45 tokens > budget 30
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
  const items = Array.from({length: 6}, () => words(10)); // 90 tokens
  const out = await reduceToReport({items, budget: 30, maxWords: 50, chat});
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
        items: [words(10), words(10), words(10)],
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
    () => reduceToReport({items: [], budget: 10, maxWords: 5, chat}),
    /Nothing to report/,
  );
  await assert.rejects(
    () => reduceToReport({items: [words(100)], budget: 50, maxWords: 5, chat}),
    /exceeds budget/,
  );
});

test("reduceToReport propagates LLM errors with context", async () => {
  const chat = async () => {
    throw new Error("boom");
  };
  await assert.rejects(
    () => reduceToReport({items: ["a"], budget: 100, maxWords: 5, chat}),
    /Final call.*boom/s,
  );
});

// ---- sources ----
function finding(query: string, urls: [string, string][]): Finding {
  return Finding.parse({
    query,
    parentQuery: "",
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
  assert.equal(findingToItem(finding("q", [])), "### q\ns");
});

test("findingToItem labels background only when present", () => {
  const f = Finding.parse({
    query: "q",
    parentQuery: "",
    summary: "S",
    background: "B",
    results: [],
    recommendedQueries: [],
  });
  assert.equal(
    findingToItem(f),
    "### q\nS\n\nBackground (model knowledge, not sourced):\nB",
  );
  f.background = "";
  assert.equal(findingToItem(f), "### q\nS");
});

test("report prompts instruct labelled background passages", async () => {
  const {chat, prompts} = fakeChat((p) =>
    p.includes("condensing") ? "short" : "FINAL",
  );
  await reduceToReport({
    items: [words(10), words(10), words(10)],
    budget: 30,
    maxWords: 50,
    chat,
  });
  for (const p of prompts) {
    assert.match(p, /Background \(model knowledge, not sourced\):/);
  }
});

test("default search budget needs LLM_CONTEXT_TOKENS of 34818", () => {
  const c = Config.defaults();
  assert.equal(
    (c.maxContextTokens ?? 0) +
      Math.ceil(1.5 * (c.maxSummaryWords ?? 0)) +
      1000,
    34818,
  );
});
