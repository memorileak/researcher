import assert from "node:assert/strict";
import {test} from "node:test";
import {
  parseReviewFile,
  renderReviewFile,
  renderSubQueryReviewFile,
  reviewMessage,
  subQueryReviewMessage,
  type SubQueryReviewView,
  truncateWords,
  type ReviewView,
  waitForReview,
} from "../../src/lib/review.js";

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

function subView(o: Partial<SubQueryReviewView> = {}): SubQueryReviewView {
  return {
    file: "data/s/next-queries.conf",
    compound: "A, B, C",
    root: "A, B, C",
    subQueries: ["s1", "s2"],
    explored: ["A, B, C", "old"],
    ...o,
  };
}

test("renderSubQueryReviewFile follows the layout and round-trips the list", () => {
  const text = renderSubQueryReviewFile(subView());
  assert.match(text, /^# Compound query: A, B, C\n#\n# The query was split/);
  assert.doesNotMatch(text, /Original question/);
  assert.match(text, /^# 1\. s1\n# 2\. s2\n#\n# Already explored/m);
  assert.match(text, /^# - old$/m);
  assert.match(text, /^s1\ns2\n$/m);
  assert.deepEqual(parseReviewFile(text), ["s1", "s2"]);
});

test("renderSubQueryReviewFile shows the original question only when it differs", () => {
  const text = renderSubQueryReviewFile(subView({root: "ROOT"}));
  assert.match(
    text,
    /^# Compound query: A, B, C\n#\n# Original question: ROOT\n#\n# The query/,
  );
  assert.deepEqual(parseReviewFile(text), ["s1", "s2"]);
});

test("renderSubQueryReviewFile never leaks hostile text as a query", () => {
  const hostile = "line1\n\nquery-like\n# x";
  const text = renderSubQueryReviewFile(
    subView({compound: hostile, root: hostile, explored: [hostile]}),
  );
  assert.deepEqual(parseReviewFile(text), ["s1", "s2"]);
  assert.deepEqual(
    parseReviewFile(renderSubQueryReviewFile(subView({subQueries: []}))),
    [],
  );
});

test("subQueryReviewMessage names the compound query, file and commands", () => {
  const m = subQueryReviewMessage(subView());
  assert.match(m, /^Compound query: A, B, C\n\n/);
  assert.match(m, /1\. s1\n2\. s2/);
  assert.match(m, /data\/s\/next-queries\.conf/);
  assert.match(m, /'done'/);
  assert.match(m, /'stop'/);
  assert.match(m, /'end'/);
  assert.match(subQueryReviewMessage(subView({subQueries: []})), /\(none\)/);
});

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
