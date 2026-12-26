import assert from "node:assert/strict";
import {test} from "node:test";
import {errmsgMatches, words, note, fakeChat, twoRoots} from "../test-util.js";
import {chat} from "../../src/lib/llm.js";
import {batchByBudget, reduceToReport} from "../../src/lib/map-reduce.js";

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
