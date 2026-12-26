import assert from "node:assert/strict";
import {test} from "node:test";
import {Config} from "../../src/struct/Config.js";
import {Decomposition} from "../../src/struct/Decomposition.js";
import {Finding} from "../../src/struct/Finding.js";
import {PendingDecomposition} from "../../src/struct/PendingDecomposition.js";
import {PendingReview} from "../../src/struct/PendingReview.js";
import {QueueItem} from "../../src/struct/QueueItem.js";
import {SearchResult} from "../../src/struct/SearchResult.js";
import {errmsgMatches, zodIssueAt} from "../test-util.js";
import {parseWith} from "../../src/lib/zod-parse.js";

test("Config.parse applies defaults", () => {
  const c = Config.parse({});
  assert.equal(c.searchTopK, 20);
  assert.equal(c.maxContextTokens, 32768);
  assert.equal(c.maxSummaryWords, 700);
  assert.equal(c.maxRecommendedQueries, 5);
  assert.equal(c.maxFinalReportWords, 4500);
  assert.equal(c.maxBackgroundWords, 200);
  assert.equal(c.enrich, true);
  assert.equal(c.breadthFirst, false);
  assert.equal(c.maxSubQueries, 10);
  assert.equal(c.decompose, true);
  assert.deepEqual(Object.keys(c), [
    "searchTopK",
    "maxContextTokens",
    "maxSummaryWords",
    "maxRecommendedQueries",
    "maxFinalReportWords",
    "maxBackgroundWords",
    "enrich",
    "breadthFirst",
    "maxSubQueries",
    "decompose",
  ]);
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
    assert.throws(() => Config.parse(bad), /expected object/);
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
    zodIssueAt("query"),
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
    zodIssueAt("parentQuery"),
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
    zodIssueAt("parentSummary"),
  );
});

test("SearchResult.parse keeps snippets and rejects bad url or snippets", () => {
  const r = SearchResult.parse({title: "t", url: "https://x", snippets: ["a"]});
  assert.deepEqual(r.snippets, ["a"]);
  assert.throws(
    () => SearchResult.parse({title: "t", url: "https://x"}),
    zodIssueAt("snippets"),
  );
  assert.throws(
    () => SearchResult.parse({title: "t", url: "", snippets: []}),
    zodIssueAt("url"),
  );
  assert.throws(
    () => SearchResult.parse({url: "u", snippets: []}),
    zodIssueAt("title"),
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
    zodIssueAt("results.0.url"),
  );
  assert.throws(
    () => Finding.parse({...good, recommendedQueries: [1]}),
    zodIssueAt("recommendedQueries.0"),
  );
  assert.throws(
    () => Finding.parse({...good, summary: 1}),
    zodIssueAt("summary"),
  );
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
  const c = Config.parse({});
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
    zodIssueAt("rootQuery"),
  );
  assert.throws(
    () => QueueItem.parse({...good, decomposed: "no"}),
    zodIssueAt("decomposed"),
  );
  assert.throws(
    () => QueueItem.parse({...good, splitFrom: undefined}),
    zodIssueAt("splitFrom"),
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
    zodIssueAt("rootQuery"),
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
    zodIssueAt("subQueries.0"),
  );
  assert.throws(
    () => PendingDecomposition.parse({item: {query: "a"}, subQueries: []}),
    zodIssueAt("item.rootQuery"),
  );
});

test("PendingReview and PendingDecomposition reject a bad item", () => {
  assert.throws(
    () => PendingReview.parse({item: {query: "a"}, finding: {}}),
    zodIssueAt("item.rootQuery"),
  );
  assert.throws(
    () => PendingDecomposition.parse({item: {query: "a"}, subQueries: []}),
    zodIssueAt("item.rootQuery"),
  );
});

test("Finding.parse reports the failing result by index", () => {
  const good = {
    query: "q",
    parentQuery: "",
    rootQuery: "q",
    summary: "s",
    background: "",
    results: [
      {title: "t", url: "u", snippets: []},
      {title: "t", url: "", snippets: []},
    ],
    recommendedQueries: [],
  };
  assert.throws(() => Finding.parse(good), zodIssueAt("results.1.url"));
});

test("Decomposition: rules and normalisation", () => {
  assert.deepEqual(Decomposition.parse({atomic: true, subQueries: []}), {
    atomic: true,
    subQueries: [],
  });
  assert.deepEqual(
    Decomposition.parse({atomic: false, subQueries: [" a ", "b"]}),
    {
      atomic: false,
      subQueries: ["a", "b"],
    },
  );
  assert.deepEqual(Decomposition.parse({atomic: false, subQueries: ["a"]}), {
    atomic: true,
    subQueries: [],
  });
  assert.throws(() => Decomposition.parse({atomic: true, subQueries: ["a"]}));
  assert.throws(() => Decomposition.parse({atomic: false, subQueries: []}));
});

test("parseWith reports the failing path and adds a trace", () => {
  const trace = {func: "t", step: "Parse item", diag: {}};
  assert.throws(
    () => parseWith(trace, QueueItem, {query: " "}),
    errmsgMatches(/at query[\s\S]*\[t\] <Parse item>/),
  );
});

test("Config: every numeric field defaults, accepts its bounds and rejects bad values", () => {
  const table: [string, number, number, number][] = [
    ["searchTopK", 20, 1, 50],
    ["maxContextTokens", 32768, 1024, 32768],
    ["maxSummaryWords", 700, 1, 100000],
    ["maxRecommendedQueries", 5, 1, 100000],
    ["maxFinalReportWords", 4500, 1, 100000],
    ["maxBackgroundWords", 200, 1, 100000],
    ["maxSubQueries", 10, 1, 100000],
  ];
  for (const [key, dflt, min, max] of table) {
    assert.equal(Config.parse({})[key as keyof Config], dflt, key);
    assert.equal(Config.parse({[key]: min})[key as keyof Config], min, key);
    assert.equal(Config.parse({[key]: max})[key as keyof Config], max, key);
    assert.throws(() => Config.parse({[key]: min - 1}), zodIssueAt(key));
    assert.throws(() => Config.parse({[key]: 1.5}), zodIssueAt(key));
    assert.throws(() => Config.parse({[key]: null}), zodIssueAt(key));
  }
  for (const key of ["enrich", "breadthFirst", "decompose"]) {
    assert.throws(() => Config.parse({[key]: "yes"}), zodIssueAt(key));
  }
});
