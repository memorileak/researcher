import assert from "node:assert/strict";
import {test} from "node:test";
import {Config} from "./Config.js";
import {Decomposition} from "./Decomposition.js";
import {Finding} from "./Finding.js";
import {PendingDecomposition} from "./PendingDecomposition.js";
import {PendingReview} from "./PendingReview.js";
import {QueueItem} from "./QueueItem.js";
import {SearchResult} from "./SearchResult.js";

test("Config.new has every field zero-valued, unlike Config.defaults", () => {
  const c = Config.new();
  assert.deepEqual(Object.keys(c).sort(), [
    "breadthFirst",
    "decompose",
    "enrich",
    "maxBackgroundWords",
    "maxContextTokens",
    "maxFinalReportWords",
    "maxRecommendedQueries",
    "maxSubQueries",
    "maxSummaryWords",
    "searchTopK",
  ]);
  assert.equal(c.searchTopK, 0);
  assert.equal(c.maxSummaryWords, 0);
  assert.equal(c.enrich, false);
  assert.equal(c.decompose, false);
  assert.equal(Config.defaults().searchTopK, 20);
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
  const q = QueueItem.parse({
    query: "a",
    parentQuery: "",
    parentSummary: "",
    rootQuery: "a",
    decomposed: false,
    splitFrom: "",
  });
  assert.equal(q.query, "a");
  assert.equal(q.parentQuery, "");
});

test("QueueItem.parse rejects blank query and missing parents", () => {
  assert.throws(
    () =>
      QueueItem.parse({
        query: " ",
        parentQuery: "",
        parentSummary: "",
        rootQuery: "a",
        decomposed: false,
        splitFrom: "",
      }),
    /Invalid query/,
  );
  assert.throws(
    () =>
      QueueItem.parse({
        query: "a",
        parentSummary: "",
        rootQuery: "a",
        decomposed: false,
        splitFrom: "",
      }),
    /Invalid parentQuery/,
  );
  assert.throws(
    () =>
      QueueItem.parse({
        query: "a",
        parentQuery: "",
        rootQuery: "a",
        decomposed: false,
        splitFrom: "",
      }),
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
    rootQuery: "q",
    summary: "s",
    background: "b",
    results: [{title: "t", url: "https://x", snippets: ["d"]}],
    recommendedQueries: ["a", "b"],
  };
  const f = Finding.parse(good);
  assert.equal(f.results[0]?.url, "https://x");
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

test("Config.parse defaults maxSubQueries to 10 and decompose to true", () => {
  const c = Config.defaults();
  assert.equal(c.maxSubQueries, 10);
  assert.equal(c.decompose, true);
  assert.equal(Config.parse({maxSubQueries: 3}).maxSubQueries, 3);
  assert.equal(Config.parse({decompose: false}).decompose, false);
});

test("Config.parse rejects bad maxSubQueries and decompose", () => {
  assert.throws(() => Config.parse({maxSubQueries: 0}), /maxSubQueries/);
  assert.throws(() => Config.parse({maxSubQueries: 1.5}), /maxSubQueries/);
  assert.throws(() => Config.parse({decompose: "yes"}), /decompose/);
});

test("QueueItem.parse rejects missing rootQuery, decomposed and splitFrom", () => {
  const good = {
    query: "a",
    parentQuery: "",
    parentSummary: "",
    rootQuery: "a",
    decomposed: false,
    splitFrom: "",
  };
  const q = QueueItem.parse(good);
  assert.equal(q.rootQuery, "a");
  assert.equal(q.decomposed, false);
  assert.equal(q.splitFrom, "");
  assert.throws(
    () => QueueItem.parse({...good, rootQuery: " "}),
    /Invalid rootQuery/,
  );
  assert.throws(
    () => QueueItem.parse({...good, decomposed: "no"}),
    /Invalid decomposed/,
  );
  assert.throws(
    () => QueueItem.parse({...good, splitFrom: undefined}),
    /Invalid splitFrom/,
  );
});

test("Finding.parse rejects a missing rootQuery", () => {
  const good = {
    query: "q",
    parentQuery: "",
    rootQuery: "q",
    summary: "s",
    background: "",
    results: [],
    recommendedQueries: [],
  };
  assert.equal(Finding.parse(good).rootQuery, "q");
  assert.throws(
    () => Finding.parse({...good, rootQuery: undefined}),
    /Invalid rootQuery/,
  );
});

test("PendingDecomposition.parse checks item and subQueries", () => {
  const item = {
    query: "a",
    parentQuery: "",
    parentSummary: "",
    rootQuery: "a",
    decomposed: false,
    splitFrom: "",
  };
  const p = PendingDecomposition.parse({item, subQueries: ["x", "y"]});
  assert.equal(p.item.query, "a");
  assert.deepEqual(p.subQueries, ["x", "y"]);
  assert.throws(
    () => PendingDecomposition.parse({item, subQueries: [1]}),
    /Invalid subQueries/,
  );
  assert.throws(
    () => PendingDecomposition.parse({item: {query: "a"}, subQueries: []}),
    /QueueItem.parse/,
  );
});

test("SearchResult.new, Finding.new and QueueItem.new are zero-valued", () => {
  assert.deepEqual({...SearchResult.new()}, {title: "", url: "", snippets: []});
  assert.deepEqual(
    {...Finding.new()},
    {
      query: "",
      parentQuery: "",
      rootQuery: "",
      summary: "",
      background: "",
      results: [],
      recommendedQueries: [],
    },
  );
  assert.deepEqual(
    {...QueueItem.new()},
    {
      query: "",
      parentQuery: "",
      parentSummary: "",
      rootQuery: "",
      decomposed: false,
      splitFrom: "",
    },
  );
});

test("Decomposition.new is zero-valued", () => {
  assert.deepEqual({...Decomposition.new()}, {atomic: false, subQueries: []});
});

test("PendingReview and PendingDecomposition: isPending follows the item", () => {
  const review = PendingReview.new();
  const split = PendingDecomposition.new();
  assert.equal(review.isPending(), false);
  assert.equal(split.isPending(), false);
  assert.deepEqual(split.subQueries, []);
  const item = {
    query: "a",
    parentQuery: "",
    parentSummary: "",
    rootQuery: "a",
    decomposed: false,
    splitFrom: "",
  };
  assert.equal(
    PendingDecomposition.parse({item, subQueries: []}).isPending(),
    true,
  );
});
