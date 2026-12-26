import assert from "node:assert/strict";
import {test} from "node:test";
import {renderSources} from "../../src/lib/sources.js";
import {finding} from "../test-util.js";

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
