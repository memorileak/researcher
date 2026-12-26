import assert from "node:assert/strict";
import {test} from "node:test";
import {errmsgMatches, env, json} from "../test-util.js";
import {braveSearch} from "../../src/lib/brave.js";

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
    errmsgMatches(/Parse response/),
  );
  const badItem: typeof fetch = async () => json({grounding: {generic: [{}]}});
  await assert.rejects(
    () => braveSearch(env, "q", limits, badItem),
    errmsgMatches(/Parse response/),
  );
});
