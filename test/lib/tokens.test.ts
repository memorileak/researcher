import assert from "node:assert/strict";
import {test} from "node:test";
import {Config} from "../../src/struct/Config.js";
import {
  countWords,
  estimateTokens,
  inputBudget,
  PROMPT_OVERHEAD_TOKENS,
} from "../../src/lib/tokens.js";
import {words} from "../test-util.js";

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

test("default search budget needs LLM_CONTEXT_TOKENS of 34818", () => {
  const c = Config.parse({});
  assert.equal(
    (c.maxContextTokens ?? 0) +
      Math.ceil(1.5 * (c.maxSummaryWords ?? 0)) +
      1000,
    34818,
  );
});
