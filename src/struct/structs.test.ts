import assert from "node:assert/strict";
import {test} from "node:test";
import {Config} from "./Config.js";
import {Finding} from "./Finding.js";
import {QueueItem} from "./QueueItem.js";
import {SearchResult} from "./SearchResult.js";

test("Config.new has every field present and undefined", () => {
  const c = Config.new();
  assert.deepEqual(Object.keys(c).sort(), [
    "breadthFirst",
    "enrich",
    "maxBackgroundWords",
    "maxContextTokens",
    "maxFinalReportWords",
    "maxRecommendedQueries",
    "maxSummaryWords",
    "searchTopK",
  ]);
  assert.equal(c.searchTopK, undefined);
});

test("Config.parse applies defaults", () => {
  const c = Config.parse({});
  assert.equal(c.searchTopK, 20);
  assert.equal(c.maxContextTokens, 32768);
  assert.equal(c.maxSummaryWords, 700);
  assert.equal(c.maxRecommendedQueries, 5);
  assert.equal(c.maxFinalReportWords, 4500);
  assert.equal(c.maxBackgroundWords, 200);
  assert.equal(c.enrich, true);
});

test("Config.parse keeps provided values", () => {
  assert.equal(Config.parse({searchTopK: 3}).searchTopK, 3);
});

test("Config.parse rejects non-positive or non-integer values", () => {
  for (const bad of [0, -1, 1.5, "3", null]) {
    assert.throws(() => Config.parse({searchTopK: bad}), /searchTopK/);
  }
});

test("Config.parse rejects non-objects", () => {
  for (const bad of [null, "x", 1, []]) {
    assert.throws(() => Config.parse(bad), /Not an object/);
  }
});

test("QueueItem.parse accepts empty parents (first query)", () => {
  const q = QueueItem.parse({query: "a", parentQuery: "", parentSummary: ""});
  assert.equal(q.query, "a");
  assert.equal(q.parentQuery, "");
});

test("QueueItem.parse rejects blank query and missing parents", () => {
  assert.throws(
    () => QueueItem.parse({query: " ", parentQuery: "", parentSummary: ""}),
    /Invalid query/,
  );
  assert.throws(
    () => QueueItem.parse({query: "a", parentSummary: ""}),
    /Invalid parentQuery/,
  );
  assert.throws(
    () => QueueItem.parse({query: "a", parentQuery: ""}),
    /Invalid parentSummary/,
  );
});

test("SearchResult.parse keeps snippets and rejects bad url or snippets", () => {
  const r = SearchResult.parse({title: "t", url: "https://x", snippets: ["a"]});
  assert.deepEqual(r.snippets, ["a"]);
  assert.throws(
    () => SearchResult.parse({title: "t", url: "https://x"}),
    /Invalid snippets/,
  );
  assert.throws(
    () => SearchResult.parse({title: "t", url: "", snippets: []}),
    /Invalid url/,
  );
  assert.throws(
    () => SearchResult.parse({url: "u", snippets: []}),
    /Invalid title/,
  );
});

test("Finding.parse parses nested results and reports the index on error", () => {
  const good = {
    query: "q",
    parentQuery: "",
    summary: "s",
    background: "b",
    results: [{title: "t", url: "https://x", snippets: ["d"]}],
    recommendedQueries: ["a", "b"],
  };
  const f = Finding.parse(good);
  assert.equal(f.results?.[0]?.url, "https://x");
  assert.throws(
    () => Finding.parse({...good, results: [{title: "t"}]}),
    /results\[0\]/,
  );
  assert.throws(
    () => Finding.parse({...good, recommendedQueries: [1]}),
    /recommendedQueries/,
  );
  assert.throws(() => Finding.parse({...good, summary: 1}), /Invalid summary/);
});

test("Config.parse enforces searchTopK and maxContextTokens ranges", () => {
  assert.equal(Config.parse({}).maxContextTokens, 32768);
  assert.equal(Config.parse({searchTopK: 50}).searchTopK, 50);
  assert.throws(() => Config.parse({searchTopK: 51}), /searchTopK/);
  assert.throws(() => Config.parse({searchTopK: 0}), /searchTopK/);
  assert.throws(
    () => Config.parse({maxContextTokens: 1023}),
    /maxContextTokens/,
  );
  assert.throws(
    () => Config.parse({maxContextTokens: 32769}),
    /maxContextTokens/,
  );
});
