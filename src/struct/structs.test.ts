import assert from "node:assert/strict";
import {test} from "node:test";
import {Config} from "./Config.js";
import {Finding} from "./Finding.js";
import {QueueItem} from "./QueueItem.js";
import {SearchResult} from "./SearchResult.js";

test("Config.new has every field present and undefined", () => {
  const c = Config.new();
  assert.deepEqual(Object.keys(c).sort(), [
    "maxFinalReportWords",
    "maxRecommendedQueries",
    "maxSummaryWords",
    "searchTopK",
  ]);
  assert.equal(c.searchTopK, undefined);
});

test("Config.parse applies defaults", () => {
  const c = Config.parse({});
  assert.equal(c.searchTopK, 10);
  assert.equal(c.maxSummaryWords, 500);
  assert.equal(c.maxRecommendedQueries, 5);
  assert.equal(c.maxFinalReportWords, 5000);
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

test("SearchResult.parse defaults description and rejects bad url", () => {
  const r = SearchResult.parse({title: "t", url: "https://x"});
  assert.equal(r.description, "");
  assert.throws(() => SearchResult.parse({title: "t", url: ""}), /Invalid url/);
  assert.throws(() => SearchResult.parse({url: "u"}), /Invalid title/);
});

test("Finding.parse parses nested results and reports the index on error", () => {
  const good = {
    query: "q",
    parentQuery: "",
    summary: "s",
    results: [{title: "t", url: "https://x", description: "d"}],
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
