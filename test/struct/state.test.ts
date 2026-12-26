import assert from "node:assert/strict";
import {test} from "node:test";
import {zodIssueAt} from "../test-util.js";
import {Config} from "../../src/struct/Config.js";
import {Env} from "../../src/struct/Env.js";
import {
  markExplored,
  ResearchState,
  startState,
} from "../../src/struct/ResearchState.js";

const goodEnv = {
  BRAVE_API_KEY: "b",
  LLM_API_KEY: "l",
  LLM_MODEL: "m",
  LLM_CONTEXT_TOKENS: "8000",
};

test("Env.parse reads vars and applies the default base url", () => {
  const e = Env.parse(goodEnv);
  assert.equal(e.llmBaseUrl, "https://api.openai.com/v1");
  assert.equal(e.llmContextTokens, 8000);
});

test("Env.parse strips trailing slashes from a custom base url", () => {
  assert.equal(
    Env.parse({...goodEnv, LLM_BASE_URL: "http://x/v1/"}).llmBaseUrl,
    "http://x/v1",
  );
});

test("Env.parse fails for each missing or invalid variable", () => {
  for (const key of Object.keys(goodEnv)) {
    const bad: Record<string, string | undefined> = {...goodEnv};
    delete bad[key];
    assert.throws(() => Env.parse(bad), new RegExp(key));
  }
  for (const v of ["0", "-5", "1.5", "abc"]) {
    assert.throws(
      () => Env.parse({...goodEnv, LLM_CONTEXT_TOKENS: v}),
      /LLM_CONTEXT_TOKENS/,
    );
  }
});

test("ResearchState.start seeds queue and explored from the queries", () => {
  const s = startState("slug", ["a", "b"], Config.parse({}));
  assert.deepEqual(
    s.queue.map((q) => q.query),
    ["a", "b"],
  );
  assert.deepEqual(s.explored, ["a", "b"]);
  assert.equal(s.queue[0]?.parentQuery, "");
  assert.equal(s.status, "running");
});

test("ResearchState round-trips through JSON", () => {
  const s = startState("slug", ["a"], Config.parse({}));
  const back = ResearchState.parse(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(
    JSON.parse(JSON.stringify(back)),
    JSON.parse(JSON.stringify(s)),
  );
  assert.deepEqual(back.explored, ["a"]);
});

test("ResearchState.parse rejects unknown version and bad status", () => {
  const raw = JSON.parse(
    JSON.stringify(startState("s", ["a"], Config.parse({}))),
  );
  assert.throws(
    () => ResearchState.parse({...raw, version: 1}),
    /older version/,
  );
  assert.throws(
    () => ResearchState.parse({...raw, status: "x"}),
    zodIssueAt("status"),
  );
  assert.throws(
    () => ResearchState.parse({...raw, queue: [{query: ""}]}),
    zodIssueAt("queue.0.query"),
  );
});

test("ResearchState.parse restores pendingReview", () => {
  const raw = JSON.parse(
    JSON.stringify(startState("s", ["a"], Config.parse({}))),
  );
  const pending = {
    item: {
      query: "a",
      parentQuery: "",
      parentSummary: "",
      rootQuery: "a",
      decomposed: false,
      splitFrom: "",
    },
    finding: {
      query: "a",
      parentQuery: "",
      rootQuery: "a",
      summary: "s",
      background: "",
      results: [],
      recommendedQueries: ["x"],
    },
  };
  const s = ResearchState.parse({...raw, pendingReview: pending});
  assert.equal(s.pendingReview?.finding.summary, "s");
  assert.throws(
    () => ResearchState.parse({...raw, pendingReview: {item: 1}}),
    zodIssueAt("pendingReview.item"),
  );
});

test("Config.parse defaults breadthFirst to false and checks the type", () => {
  assert.equal(Config.parse({}).breadthFirst, false);
  assert.equal(Config.parse({breadthFirst: true}).breadthFirst, true);
  assert.throws(() => Config.parse({breadthFirst: "yes"}), /breadthFirst/);
});

test("ResearchState is version 5 and rejects version 4", () => {
  const s = startState("s", ["a"], Config.parse({}));
  assert.equal(s.version, 5);
  const raw = JSON.parse(JSON.stringify(s));
  assert.throws(
    () => ResearchState.parse({...raw, version: 4}),
    /older version/,
  );
});

test("ResearchState.parse requires config.breadthFirst", () => {
  const raw = JSON.parse(
    JSON.stringify(startState("s", ["a"], Config.parse({}))),
  );
  delete raw.config.breadthFirst;
  assert.throws(() => ResearchState.parse(raw), /breadthFirst/);
});

test("ResearchState.start sets root items and no pending decomposition", () => {
  const s = startState("s", ["a b"], Config.parse({}));
  const item = s.queue[0];
  assert.equal(item?.rootQuery, "a b");
  assert.equal(item?.decomposed, false);
  assert.equal(item?.splitFrom, "");
  assert.equal(s.pendingDecomposition, null);
  const json = JSON.parse(JSON.stringify(s));
  assert.equal(json.pendingDecomposition, null);
  assert.equal(ResearchState.parse(json).pendingDecomposition, null);
});

test("ResearchState round-trips pendingDecomposition and rejects both pendings", () => {
  const s = startState("s", ["a"], Config.parse({}));
  const item = s.queue[0];
  const raw = JSON.parse(JSON.stringify(s));
  raw.pendingDecomposition = {item, subQueries: ["x", "y"]};
  const parsed = ResearchState.parse(raw);
  assert.deepEqual(parsed.pendingDecomposition?.subQueries, ["x", "y"]);
  raw.pendingReview = {
    item,
    finding: {
      query: "a",
      parentQuery: "",
      rootQuery: "a",
      summary: "s",
      background: "",
      results: [],
      recommendedQueries: [],
    },
  };
  assert.throws(() => ResearchState.parse(raw), /Both pendingReview/);
});

const fixtureItem = {
  query: "q",
  parentQuery: "",
  parentSummary: "",
  rootQuery: "q",
  decomposed: false,
  splitFrom: "",
};

const fixtureFinding = {
  query: "q",
  parentQuery: "",
  rootQuery: "q",
  summary: "s",
  background: "",
  results: [{title: "t", url: "http://u", snippets: ["x"]}],
  recommendedQueries: ["r"],
};

function fixtureState(extra: Record<string, unknown>): Record<string, unknown> {
  return {
    version: 5,
    slug: "slug",
    config: JSON.parse(JSON.stringify(Config.parse({}))),
    queue: [fixtureItem],
    explored: ["q"],
    findings: [fixtureFinding],
    pendingReview: null,
    pendingDecomposition: null,
    status: "running",
    ...extra,
  };
}

test("v5 state with nothing pending round-trips byte for byte", () => {
  const raw = fixtureState({});
  assert.equal(
    JSON.stringify(ResearchState.parse(raw), null, 2),
    JSON.stringify(raw, null, 2),
  );
});

test("v5 state with pendingReview round-trips byte for byte", () => {
  const raw = fixtureState({
    pendingReview: {item: fixtureItem, finding: fixtureFinding},
  });
  assert.equal(
    JSON.stringify(ResearchState.parse(raw), null, 2),
    JSON.stringify(raw, null, 2),
  );
});

test("v5 state with pendingDecomposition round-trips byte for byte", () => {
  const raw = fixtureState({
    pendingDecomposition: {item: fixtureItem, subQueries: ["a", "b"]},
  });
  assert.equal(
    JSON.stringify(ResearchState.parse(raw), null, 2),
    JSON.stringify(raw, null, 2),
  );
});

test("ResearchState.parse rejects both pendings set", () => {
  const raw = fixtureState({
    pendingReview: {item: fixtureItem, finding: fixtureFinding},
    pendingDecomposition: {item: fixtureItem, subQueries: ["a"]},
  });
  assert.throws(() => ResearchState.parse(raw), /Both pending/);
});

test("ResearchState.parse rejects a non-5 version", () => {
  assert.throws(() => ResearchState.parse(fixtureState({version: 4})), /older/);
});

test("markExplored adds each query once and keeps order", () => {
  const s = startState("s", ["a"], Config.parse({}));
  markExplored(s, ["b", "a", "c", "b"]);
  assert.deepEqual(s.explored, ["a", "b", "c"]);
});

test("ResearchState.parse accepts a missing pending field as null", () => {
  const raw = fixtureState({});
  delete raw["pendingReview"];
  delete raw["pendingDecomposition"];
  const s = ResearchState.parse(raw);
  assert.equal(s.pendingReview, null);
  assert.equal(s.pendingDecomposition, null);
});
