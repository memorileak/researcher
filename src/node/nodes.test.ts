import assert from "node:assert/strict";
import {readFile, writeFile} from "node:fs/promises";
import {test} from "node:test";
import {
  loadState,
  reportPath,
  reviewPath,
  saveState,
  statePath,
} from "../lib/store.js";
import {Command} from "../struct/Command.js";
import {Finding} from "../struct/Finding.js";
import {PendingReview} from "../struct/PendingReview.js";
import {QueueItem} from "../struct/QueueItem.js";
import {Config} from "../struct/Config.js";
import {ResearchState} from "../struct/ResearchState.js";
import {EnqueueNode} from "./EnqueueNode.js";
import {InitNode} from "./InitNode.js";
import {PickQueryNode} from "./PickQueryNode.js";
import {ReportNode} from "./ReportNode.js";
import {ReviewQueriesNode} from "./ReviewQueriesNode.js";
import {SearchNode} from "./SearchNode.js";
import {SummarizeNode} from "./SummarizeNode.js";
import {
  makeShared,
  startState,
  stubFetch,
  summaryReply,
  withTmp,
} from "./testUtil.js";

function pending(query: string, summary: string, recommended: string[]) {
  const p = PendingReview.new();
  p.item = QueueItem.parse({query, parentQuery: "", parentSummary: ""});
  p.finding = Finding.parse({
    query,
    parentQuery: "",
    summary,
    background: "",
    results: [{title: "T", url: "https://u", snippets: []}],
    recommendedQueries: recommended,
  });
  return p;
}

// ---- InitNode ----
test("InitNode: new research seeds queue/explored and saves", async () => {
  await withTmp(async (dir) => {
    const cmd = Command.parse([
      "new",
      "--query",
      "a",
      "--query",
      "b",
      "--slug",
      "s",
    ]);
    const shared = makeShared(dir);
    const action = await new InitNode(cmd).run(shared);
    assert.equal(action, "pick");
    const saved = await loadState(dir, "s");
    assert.deepEqual(
      saved.queue?.map((q) => q.query),
      ["a", "b"],
    );
    assert.deepEqual([...(saved.explored ?? [])], ["a", "b"]);
  });
});

test("InitNode: new research refuses an existing slug", async () => {
  await withTmp(async (dir) => {
    const cmd = Command.parse(["new", "--query", "a", "--slug", "s"]);
    await new InitNode(cmd).run(makeShared(dir));
    await assert.rejects(
      () => new InitNode(cmd).run(makeShared(dir)),
      /already exists/,
    );
  });
});

test("InitNode: derives a slug when none is given", async () => {
  await withTmp(async (dir) => {
    const shared = makeShared(dir);
    await new InitNode(Command.parse(["new", "--query", "Hello World"])).run(
      shared,
    );
    assert.match(shared.state?.slug ?? "", /^hello-world-/);
  });
});

test("InitNode: resume picks the right action per state", async () => {
  await withTmp(async (dir) => {
    const cases: [
      string,
      (s: ReturnType<typeof startState>) => void,
      string,
    ][] = [
      ["running", () => {}, "pick"],
      ["empty-queue", (s) => (s.queue = []), "finish"],
      ["pending", (s) => (s.pendingReview = pending("a", "s", [])), "review"],
      ["reporting", (s) => (s.status = "reporting"), "finish"],
      ["done-no-report", (s) => (s.status = "done"), "finish"],
    ];
    for (const [slug, mutate, expected] of cases) {
      const state = startState(slug, ["a"]);
      mutate(state);
      await saveState(dir, state);
      const action = await new InitNode(Command.parse(["resume", slug])).run(
        makeShared(dir),
      );
      assert.equal(action, expected, slug);
    }
  });
});

test("InitNode: resume of a done research with a report exits", async () => {
  await withTmp(async (dir) => {
    const state = startState("d", ["a"]);
    state.status = "done";
    await saveState(dir, state);
    await writeFile(reportPath(dir, "d"), "# r");
    const action = await new InitNode(Command.parse(["resume", "d"])).run(
      makeShared(dir),
    );
    assert.equal(action, "exit");
  });
});

test("InitNode: resume overrides are applied and saved", async () => {
  await withTmp(async (dir) => {
    await saveState(dir, startState("o", ["a"]));
    const cmd = Command.parse(["resume", "o", "--search-top-k", "3"]);
    await new InitNode(cmd).run(makeShared(dir));
    const saved = await loadState(dir, "o");
    assert.equal(saved.config?.searchTopK, 3);
    assert.equal(saved.config?.maxSummaryWords, 700);
  });
});

test("InitNode: resume fails for an unknown slug", async () => {
  await withTmp(async (dir) => {
    await assert.rejects(
      () =>
        new InitNode(Command.parse(["resume", "nope"])).run(makeShared(dir)),
      /Read state file/,
    );
  });
});

// ---- Pick + Search ----
test("PickQueryNode: dequeues FIFO into shared.current without saving", async () => {
  await withTmp(async (dir) => {
    const state = startState("p", ["a", "b"]);
    await saveState(dir, state);
    const shared = makeShared(dir, {state});
    await new PickQueryNode().run(shared);
    assert.equal(shared.current?.query, "a");
    assert.deepEqual(
      state.queue?.map((q) => q.query),
      ["b"],
    );
    const onDisk = await loadState(dir, "p");
    assert.equal(onDisk.queue?.length, 2);
  });
});

test("PickQueryNode: fails on an empty queue", async () => {
  await withTmp(async (dir) => {
    const state = startState("p", ["a"]);
    state.queue = [];
    await assert.rejects(
      () => new PickQueryNode().run(makeShared(dir, {state})),
      /Queue is empty/,
    );
  });
});

test("SearchNode: searches with topK and stores results", async () => {
  await withTmp(async (dir) => {
    const state = startState("s", ["a"]);
    const stub = stubFetch(() => "");
    const shared = makeShared(dir, {state, fetchFn: stub.fetchFn});
    shared.current = state.queue?.[0];
    await new SearchNode().run(shared);
    assert.deepEqual(stub.braveQueries, ["a"]);
    assert.equal(shared.results?.length, 1);
  });
});

test("SearchNode: surfaces Brave failures with context", async () => {
  await withTmp(async (dir) => {
    const state = startState("s", ["a"]);
    const shared = makeShared(dir, {
      state,
      fetchFn: async () => new Response("{}", {status: 500}),
    });
    shared.current = state.queue?.[0];
    await assert.rejects(() => new SearchNode().run(shared), /Brave search/);
  });
});

// ---- Summarize ----
test("SummarizeNode: appends a finding, sets pendingReview and saves", async () => {
  await withTmp(async (dir) => {
    const state = startState("m", ["a"]);
    await saveState(dir, state);
    const stub = stubFetch(() => summaryReply("sum a", ["x", "y"]));
    const shared = makeShared(dir, {state, fetchFn: stub.fetchFn});
    shared.current = state.queue?.shift();
    shared.results = [];
    await new SummarizeNode().run(shared);

    const saved = await loadState(dir, "m");
    assert.equal(saved.findings?.[0]?.summary, "sum a");
    assert.deepEqual(saved.pendingReview?.finding?.recommendedQueries, [
      "x",
      "y",
    ]);
    assert.equal(saved.pendingReview?.item?.query, "a");
    assert.equal(saved.queue?.length, 0);
    assert.match(stub.llmPrompts[0] ?? "", /Current query: a/);
  });
});

test("SummarizeNode: malformed LLM output fails and leaves disk state valid", async () => {
  await withTmp(async (dir) => {
    const state = startState("m", ["a"]);
    await saveState(dir, state);
    const stub = stubFetch(() => "not json");
    const shared = makeShared(dir, {state, fetchFn: stub.fetchFn});
    shared.current = state.queue?.shift();
    shared.results = [];
    await assert.rejects(
      () => new SummarizeNode().run(shared),
      /Parse LLM reply/,
    );
    const saved = await loadState(dir, "m");
    assert.equal(saved.queue?.length, 1);
    assert.equal(saved.pendingReview, undefined);
  });
});

// ---- Review ----
test("ReviewQueriesNode: writes the file, waits, reads the edited list", async () => {
  await withTmp(async (dir) => {
    const state = startState("r", ["a"]);
    state.pendingReview = pending("a", "s", ["rec1", "rec2"]);
    const file = reviewPath(dir, "r");
    const messages: string[] = [];
    const ask = async (m: string) => {
      messages.push(m);
      const written = await readFile(file, "utf8");
      assert.match(written, /^rec1$/m);
      assert.match(written, /^# Current query: a\n#\n# Summary:\n# s\n#\n/);
      await writeFile(file, "# c\nedited\n\nrec2\n");
      return "done";
    };
    const shared = makeShared(dir, {state, ask});
    await new ReviewQueriesNode().run(shared);
    assert.deepEqual(shared.nextQueries, ["edited", "rec2"]);
    assert.match(messages[0] ?? "", /1\. rec1\n2\. rec2/);
    assert.match(messages[0] ?? "", /^Current query: a\n\nSummary:\ns\n\n/);
  });
});

test("ReviewQueriesNode: stop and end ignore the edited file", async () => {
  for (const command of ["stop", "end"] as const) {
    await withTmp(async (dir) => {
      const state = startState("r", ["a"]);
      state.pendingReview = pending("a", "s", ["rec1"]);
      const file = reviewPath(dir, "r");
      const ask = async () => {
        await writeFile(file, "edited\n");
        return command;
      };
      const shared = makeShared(dir, {state, ask});
      await new ReviewQueriesNode().run(shared);
      assert.deepEqual(shared.nextQueries, []);
      assert.equal(shared.reviewCommand, command);
    });
  }
});

test("ReviewQueriesNode: fails without a pending review", async () => {
  await withTmp(async (dir) => {
    const shared = makeShared(dir, {
      state: startState("r", ["a"]),
      ask: async () => "done",
    });
    await assert.rejects(
      () => new ReviewQueriesNode().run(shared),
      /No pending review/,
    );
  });
});

// ---- Enqueue ----
test("EnqueueNode: enqueues with parent info; duplicates are explored again", async () => {
  await withTmp(async (dir) => {
    const state = startState("e", ["a"]);
    state.queue = [];
    state.pendingReview = pending("a", "sum a", []);
    const shared = makeShared(dir, {state});
    shared.nextQueries = ["a", "new"];
    const action = await new EnqueueNode().run(shared);

    assert.equal(action, "continue");
    assert.deepEqual(
      state.queue?.map((q) => q.query),
      ["a", "new"],
    );
    assert.equal(state.queue?.[1]?.parentQuery, "a");
    assert.equal(state.queue?.[1]?.parentSummary, "sum a");
    assert.deepEqual([...(state.explored ?? [])], ["a", "new"]);
    assert.equal(state.pendingReview, undefined);
    const saved = await loadState(dir, "e");
    assert.equal(saved.queue?.length, 2);
    assert.equal(saved.pendingReview, undefined);
    assert.equal(saved.status, "running");
  });
});

test("EnqueueNode: an empty list continues while the queue is non-empty", async () => {
  await withTmp(async (dir) => {
    const state = startState("e", ["a", "b"]);
    state.queue = state.queue?.slice(1) ?? [];
    state.pendingReview = pending("a", "s", []);
    const shared = makeShared(dir, {state});
    shared.nextQueries = [];
    assert.equal(await new EnqueueNode().run(shared), "continue");
    const saved = await loadState(dir, "e");
    assert.equal(saved.status, "running");
    assert.equal(saved.queue?.length, 1);
  });
});

test("EnqueueNode: an empty list with an empty queue finishes", async () => {
  await withTmp(async (dir) => {
    const state = startState("e", ["a"]);
    state.queue = [];
    state.pendingReview = pending("a", "s", []);
    const shared = makeShared(dir, {state});
    shared.nextQueries = [];
    assert.equal(await new EnqueueNode().run(shared), "finish");
    assert.equal((await loadState(dir, "e")).status, "reporting");
  });
});

test("EnqueueNode: stop keeps the queue; end empties it and finishes", async () => {
  await withTmp(async (dir) => {
    const state = startState("e", ["a", "b", "c"]);
    state.queue = state.queue?.slice(1) ?? [];
    state.pendingReview = pending("a", "s", []);
    const shared = makeShared(dir, {state});
    shared.nextQueries = [];
    shared.reviewCommand = "stop";
    assert.equal(await new EnqueueNode().run(shared), "continue");
    assert.equal((await loadState(dir, "e")).queue?.length, 2);

    state.pendingReview = pending("b", "s", []);
    shared.reviewCommand = "end";
    assert.equal(await new EnqueueNode().run(shared), "finish");
    const saved = await loadState(dir, "e");
    assert.equal(saved.queue?.length, 0);
    assert.equal(saved.status, "reporting");
    assert.equal(saved.pendingReview, undefined);
  });
});

test("EnqueueNode: fails without next queries", async () => {
  await withTmp(async (dir) => {
    const state = startState("e", ["a"]);
    state.pendingReview = pending("a", "s", []);
    await assert.rejects(
      () => new EnqueueNode().run(makeShared(dir, {state})),
      /No next queries/,
    );
  });
});

// ---- Report ----
function reportState(slug: string, n: number) {
  const state = startState(slug, ["a"]);
  state.status = "reporting";
  state.findings = Array.from({length: n}, (_, i) =>
    Finding.parse({
      query: `q${i}`,
      parentQuery: "",
      summary: `summary ${i} ${"word ".repeat(40)}`,
      background: "",
      results: [{title: `T${i}`, url: `https://u/${i}`, snippets: []}],
      recommendedQueries: [],
    }),
  );
  return state;
}

test("ReportNode: single LLM call, Sources appended, status done", async () => {
  await withTmp(async (dir) => {
    const state = reportState("rp", 2);
    await saveState(dir, state);
    const stub = stubFetch(() => "# Report body");
    const shared = makeShared(dir, {state, fetchFn: stub.fetchFn});
    await new ReportNode().run(shared);

    assert.equal(stub.llmPrompts.length, 1);
    assert.match(stub.llmPrompts[0] ?? "", /at most 4500 words/);
    const report = await readFile(reportPath(dir, "rp"), "utf8");
    assert.match(
      report,
      /^# Report body\n\n## Sources\n\n### q0\n- \[T0\]\(https:\/\/u\/0\)/,
    );
    assert.equal((await loadState(dir, "rp")).status, "done");
  });
});

test("ReportNode: a tiny context forces map-reduce", async () => {
  await withTmp(async (dir) => {
    const state = reportState("rp", 4);
    state.config =
      state.config && Object.assign(state.config, {maxFinalReportWords: 10});
    await saveState(dir, state);
    const stub = stubFetch((p) =>
      p.includes("condensing") ? "tiny" : "FINAL",
    );
    // budget = 1300 - 15 - 1000 = 285 tokens; 4 findings ~ 4*~63 tokens does not fit
    const shared = makeShared(dir, {
      state,
      fetchFn: stub.fetchFn,
      contextTokens: 1200,
    });
    await new ReportNode().run(shared);

    const maps = stub.llmPrompts.filter((p) => p.includes("condensing"));
    assert.ok(maps.length >= 2, `maps=${maps.length}`);
    assert.match(await readFile(reportPath(dir, "rp"), "utf8"), /^FINAL/);
  });
});

test("ReportNode: fails when the context cannot hold the report", async () => {
  await withTmp(async (dir) => {
    const shared = makeShared(dir, {
      state: reportState("rp", 1),
      fetchFn: stubFetch(() => "x").fetchFn,
      contextTokens: 100,
    });
    await assert.rejects(() => new ReportNode().run(shared), /too small/);
  });
});

test("state file path is under data/<slug>/", () => {
  assert.equal(statePath("data", "x"), "data/x/state.json");
});

test("InitNode: new saves the order from --breadth-first", async () => {
  await withTmp(async (dir) => {
    const depth = makeShared(dir);
    await new InitNode(Command.parse(["new", "--query", "a"])).run(depth);
    assert.equal(depth.state?.config?.breadthFirst, false);

    const breadth = makeShared(dir);
    await new InitNode(
      Command.parse(["new", "--query", "a", "--breadth-first"]),
    ).run(breadth);
    assert.equal(breadth.state?.config?.breadthFirst, true);
  });
});

test("EnqueueNode: depth-first puts new queries first, breadth-first last", async () => {
  for (const breadthFirst of [false, true]) {
    await withTmp(async (dir) => {
      const config = Config.parse({breadthFirst});
      const state = ResearchState.start("e", ["a", "b"], config);
      state.queue = state.queue?.slice(1) ?? [];
      state.pendingReview = pending("a", "sum a", []);
      const shared = makeShared(dir, {state});
      shared.nextQueries = ["a1", "a2"];
      assert.equal(await new EnqueueNode().run(shared), "continue");
      assert.deepEqual(
        state.queue?.map((q) => q.query),
        breadthFirst ? ["b", "a1", "a2"] : ["a1", "a2", "b"],
      );
      assert.equal(
        state.queue?.find((q) => q.query === "a2")?.parentQuery,
        "a",
      );
    });
  }
});
