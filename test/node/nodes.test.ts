import assert from "node:assert/strict";
import {readFile, writeFile} from "node:fs/promises";
import {test} from "node:test";
import {
  loadState,
  reportPath,
  reviewPath,
  saveState,
  statePath,
} from "../../src/lib/store.js";
import {parseCommand} from "../../src/struct/Command.js";
import {Finding} from "../../src/struct/Finding.js";
import {PendingDecomposition} from "../../src/struct/PendingDecomposition.js";
import {PendingReview} from "../../src/struct/PendingReview.js";
import {QueueItem} from "../../src/struct/QueueItem.js";
import {Config} from "../../src/struct/Config.js";
import {ResearchState} from "../../src/struct/ResearchState.js";
import {EnqueueNode} from "../../src/node/EnqueueNode.js";
import {EnqueueSubQueriesNode} from "../../src/node/EnqueueSubQueriesNode.js";
import {InitNode} from "../../src/node/InitNode.js";
import {PickQueryNode} from "../../src/node/PickQueryNode.js";
import {ReportNode} from "../../src/node/ReportNode.js";
import {ReviewQueriesNode} from "../../src/node/ReviewQueriesNode.js";
import {ReviewSubQueriesNode} from "../../src/node/ReviewSubQueriesNode.js";
import {SearchNode} from "../../src/node/SearchNode.js";
import {DecomposeNode} from "../../src/node/DecomposeNode.js";
import {SummarizeNode} from "../../src/node/SummarizeNode.js";
import {
  makeShared,
  startState,
  stubFetch,
  summaryReply,
  withTmp,
  errmsgMatches,
} from "../test-util.js";

function pending(query: string, summary: string, recommended: string[]) {
  const p = PendingReview.parse({
    item: {
      query,
      parentQuery: "",
      parentSummary: "",
      rootQuery: query,
      decomposed: false,
      splitFrom: "",
    },
    finding: {
      query,
      parentQuery: "",
      rootQuery: query,
      summary,
      background: "",
      results: [{title: "T", url: "https://u", snippets: []}],
      recommendedQueries: recommended,
    },
  });
  return p;
}

// ---- InitNode ----
test("InitNode: new research seeds queue/explored and saves", async () => {
  await withTmp(async (dir) => {
    const cmd = parseCommand([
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
      saved.queue.map((q) => q.query),
      ["a", "b"],
    );
    assert.deepEqual([...saved.explored], ["a", "b"]);
  });
});

test("InitNode: new research refuses an existing slug", async () => {
  await withTmp(async (dir) => {
    const cmd = parseCommand(["new", "--query", "a", "--slug", "s"]);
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
    await new InitNode(parseCommand(["new", "--query", "Hello World"])).run(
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
      const action = await new InitNode(parseCommand(["resume", slug])).run(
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
    const action = await new InitNode(parseCommand(["resume", "d"])).run(
      makeShared(dir),
    );
    assert.equal(action, "exit");
  });
});

test("InitNode: resume overrides are applied and saved", async () => {
  await withTmp(async (dir) => {
    await saveState(dir, startState("o", ["a"]));
    const cmd = parseCommand(["resume", "o", "--search-top-k", "3"]);
    await new InitNode(cmd).run(makeShared(dir));
    const saved = await loadState(dir, "o");
    assert.equal(saved.config.searchTopK, 3);
    assert.equal(saved.config.maxSummaryWords, 700);
  });
});

test("InitNode: resume fails for an unknown slug", async () => {
  await withTmp(async (dir) => {
    await assert.rejects(
      () => new InitNode(parseCommand(["resume", "nope"])).run(makeShared(dir)),
      errmsgMatches(/Read state file/),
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
      state.queue.map((q) => q.query),
      ["b"],
    );
    const onDisk = await loadState(dir, "p");
    assert.equal(onDisk.queue.length, 2);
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
    shared.current = state.queue[0] ?? null;
    await new SearchNode().run(shared);
    assert.deepEqual(stub.braveQueries, ["a"]);
    assert.equal(shared.results.length, 1);
  });
});

test("SearchNode: surfaces Brave failures with context", async () => {
  await withTmp(async (dir) => {
    const state = startState("s", ["a"]);
    const shared = makeShared(dir, {
      state,
      fetchFn: async () => new Response("{}", {status: 500}),
    });
    shared.current = state.queue[0] ?? null;
    await assert.rejects(
      () => new SearchNode().run(shared),
      errmsgMatches(/Brave search/),
    );
  });
});

// ---- Summarize ----
test("SummarizeNode: appends a finding, sets pendingReview and saves", async () => {
  await withTmp(async (dir) => {
    const state = startState("m", ["a"]);
    await saveState(dir, state);
    const stub = stubFetch(() => summaryReply("sum a", ["x", "y"]));
    const shared = makeShared(dir, {state, fetchFn: stub.fetchFn});
    shared.current = state.queue.shift() ?? null;
    shared.results = [];
    await new SummarizeNode().run(shared);

    const saved = await loadState(dir, "m");
    assert.equal(saved.findings[0]?.summary, "sum a");
    assert.equal(saved.findings[0]?.rootQuery, "a");
    assert.deepEqual(saved.pendingReview?.finding.recommendedQueries, [
      "x",
      "y",
    ]);
    assert.equal(saved.pendingReview?.item.query, "a");
    assert.equal(saved.queue.length, 0);
    assert.match(stub.llmPrompts[0] ?? "", /Current query: a/);
  });
});

test("SummarizeNode: malformed LLM output fails and leaves disk state valid", async () => {
  await withTmp(async (dir) => {
    const state = startState("m", ["a"]);
    await saveState(dir, state);
    const stub = stubFetch(() => "not json");
    const shared = makeShared(dir, {state, fetchFn: stub.fetchFn});
    shared.current = state.queue.shift() ?? null;
    shared.results = [];
    await assert.rejects(
      () => new SummarizeNode().run(shared),
      errmsgMatches(/Parse LLM reply/),
    );
    const saved = await loadState(dir, "m");
    assert.equal(saved.queue.length, 1);
    assert.equal(saved.pendingReview, null);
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

// ---- ReviewSubQueries ----
function pendingSplit(query: string, subQueries: string[]) {
  return PendingDecomposition.parse({
    item: {
      query,
      parentQuery: "",
      parentSummary: "",
      rootQuery: "ROOT",
      decomposed: false,
      splitFrom: "",
    },
    subQueries,
  });
}

test("ReviewSubQueriesNode: writes the file, waits, reads the edited list", async () => {
  await withTmp(async (dir) => {
    const state = startState("r", ["a"]);
    state.pendingDecomposition = pendingSplit("a b", ["s1", "s2"]);
    const file = reviewPath(dir, "r");
    const messages: string[] = [];
    const ask = async (m: string) => {
      messages.push(m);
      const written = await readFile(file, "utf8");
      assert.match(
        written,
        /^# Compound query: a b\n#\n# Original question: ROOT/,
      );
      assert.match(written, /^s1\ns2$/m);
      await writeFile(file, "# c\ns1 edited\n\ns3\n");
      return "DONE ";
    };
    const shared = makeShared(dir, {state, ask});
    await new ReviewSubQueriesNode().run(shared);
    assert.deepEqual(shared.nextQueries, ["s1 edited", "s3"]);
    assert.equal(shared.reviewCommand, "done");
    assert.match(messages[0] ?? "", /^Compound query: a b/);
  });
});

test("ReviewSubQueriesNode: stop and end ignore the edited file, other answers re-prompt", async () => {
  for (const command of ["stop", "end"] as const) {
    await withTmp(async (dir) => {
      const state = startState("r", ["a"]);
      state.pendingDecomposition = pendingSplit("a b", ["s1", "s2"]);
      const file = reviewPath(dir, "r");
      const answers = ["what", command];
      let asked = 0;
      const ask = async () => {
        await writeFile(file, "edited\n");
        asked += 1;
        return answers.shift() ?? "";
      };
      const shared = makeShared(dir, {state, ask});
      await new ReviewSubQueriesNode().run(shared);
      assert.equal(asked, 2);
      assert.deepEqual(shared.nextQueries, []);
      assert.equal(shared.reviewCommand, command);
    });
  }
});

test("ReviewSubQueriesNode: fails without a pending decomposition", async () => {
  await withTmp(async (dir) => {
    const shared = makeShared(dir, {
      state: startState("r", ["a"]),
      ask: async () => "done",
    });
    await assert.rejects(
      () => new ReviewSubQueriesNode().run(shared),
      /No pending decomposition/,
    );
  });
});

// ---- EnqueueSubQueries ----
function splitShared(
  dir: string,
  config: Config,
  queue: string[],
  command: "done" | "stop" | "end",
  subs: string[],
) {
  const state = startState("q", ["x"], config);
  state.queue = queue.map((q) =>
    QueueItem.parse({
      query: q,
      parentQuery: "",
      parentSummary: "",
      rootQuery: q,
      decomposed: false,
      splitFrom: "",
    }),
  );
  state.pendingDecomposition = pendingSplit("a b", ["ignored"]);
  const shared = makeShared(dir, {state});
  shared.nextQueries = command === "done" ? subs : [];
  shared.reviewCommand = command;
  return {state, shared};
}

test("EnqueueSubQueriesNode: depth-first puts sub-queries before the queue, breadth-first after", async () => {
  for (const breadthFirst of [false, true]) {
    await withTmp(async (dir) => {
      const {state, shared} = splitShared(
        dir,
        Config.parse({breadthFirst}),
        ["B"],
        "done",
        ["s1", "s2"],
      );
      const action = await new EnqueueSubQueriesNode().run(shared);
      assert.equal(action, "continue");
      assert.deepEqual(
        state.queue.map((q) => q.query),
        breadthFirst ? ["B", "s1", "s2"] : ["s1", "s2", "B"],
      );
      assert.equal(state.pendingDecomposition, null);
      assert.equal(state.status, "running");
      assert.deepEqual(state.explored, ["x", "s1", "s2"]);
      const saved = await loadState(dir, "q");
      assert.equal(saved.pendingDecomposition, null);
      assert.equal(saved.queue.length, 3);
    });
  }
});

test("EnqueueSubQueriesNode: sub-queries carry root, split source and inherited parent", async () => {
  await withTmp(async (dir) => {
    const {state, shared} = splitShared(dir, Config.parse({}), [], "done", [
      "s1",
    ]);
    const compound = state.pendingDecomposition?.item;
    if (compound !== undefined) {
      compound.parentQuery = "par";
      compound.parentSummary = "par sum";
    }
    await new EnqueueSubQueriesNode().run(shared);
    const sub = state.queue[0];
    assert.equal(sub?.rootQuery, "ROOT");
    assert.equal(sub?.decomposed, true);
    assert.equal(sub?.splitFrom, "a b");
    assert.equal(sub?.parentQuery, "par");
    assert.equal(sub?.parentSummary, "par sum");
  });
});

test("EnqueueSubQueriesNode: stop and an empty list add nothing; end clears the queue", async () => {
  await withTmp(async (dir) => {
    const stop = splitShared(dir, Config.parse({}), ["B"], "stop", []);
    assert.equal(
      await new EnqueueSubQueriesNode().run(stop.shared),
      "continue",
    );
    assert.deepEqual(
      stop.state.queue.map((q) => q.query),
      ["B"],
    );

    const empty = splitShared(dir, Config.parse({}), ["B"], "done", []);
    assert.equal(
      await new EnqueueSubQueriesNode().run(empty.shared),
      "continue",
    );
    assert.equal(empty.state.queue.length, 1);

    const end = splitShared(dir, Config.parse({}), ["B", "C"], "end", []);
    assert.equal(await new EnqueueSubQueriesNode().run(end.shared), "finish");
    assert.equal(end.state.queue.length, 0);
    assert.equal(end.state.status, "reporting");
  });
});

test("EnqueueSubQueriesNode: an empty queue after stop finishes", async () => {
  await withTmp(async (dir) => {
    const {state, shared} = splitShared(dir, Config.parse({}), [], "stop", []);
    assert.equal(await new EnqueueSubQueriesNode().run(shared), "finish");
    assert.equal(state.status, "reporting");
    assert.equal((await loadState(dir, "q")).status, "reporting");
  });
});

test("EnqueueSubQueriesNode: fails without a pending decomposition", async () => {
  await withTmp(async (dir) => {
    const shared = makeShared(dir, {state: startState("q", ["a"])});
    shared.nextQueries = [];
    await assert.rejects(
      () => new EnqueueSubQueriesNode().run(shared),
      /No pending decomposition/,
    );
  });
});

test("InitNode: resume goes to review-split when a decomposition is pending", async () => {
  await withTmp(async (dir) => {
    const state = startState("rs", ["a"]);
    state.queue = [];
    state.pendingDecomposition = pendingSplit("a b", ["s1", "s2"]);
    await saveState(dir, state);
    const shared = makeShared(dir);
    const action = await new InitNode(parseCommand(["resume", "rs"])).run(
      shared,
    );
    assert.equal(action, "review-split");
    assert.deepEqual(shared.state?.pendingDecomposition?.subQueries, [
      "s1",
      "s2",
    ]);
  });
});

// ---- Decompose ----
async function runDecompose(
  dir: string,
  reply: string,
  config: Config,
  mutate: (item: QueueItem) => void = () => undefined,
) {
  const state = startState("dc", ["A B"], config);
  await saveState(dir, state);
  const stub = stubFetch(
    () => "unused",
    () => reply,
  );
  const shared = makeShared(dir, {state, fetchFn: stub.fetchFn});
  const current = state.queue.shift();
  assert.ok(current);
  mutate(current);
  shared.current = current;
  const action = await new DecomposeNode().run(shared);
  return {action, state, stub, dir};
}

test("DecomposeNode: a compound query is saved as pending and not queued", async () => {
  await withTmp(async (dir) => {
    const reply = '{"atomic":false,"subQueries":["s1","s2","s3"]}';
    const r = await runDecompose(dir, reply, Config.parse({}));
    assert.equal(r.action, "split");
    assert.equal(r.stub.decomposePrompts.length, 1);
    assert.match(r.stub.decomposePrompts[0] ?? "", /Query: A B/);
    assert.equal(r.state.queue.length, 0);

    const saved = await loadState(dir, "dc");
    assert.equal(saved.pendingDecomposition?.item.query, "A B");
    assert.deepEqual(saved.pendingDecomposition?.subQueries, [
      "s1",
      "s2",
      "s3",
    ]);
    assert.equal(saved.queue.length, 0);
    assert.equal(saved.pendingReview, null);
  });
});

test("DecomposeNode: an atomic query goes to search and saves nothing pending", async () => {
  await withTmp(async (dir) => {
    const reply = '{"atomic":true,"subQueries":[]}';
    const r = await runDecompose(dir, reply, Config.parse({}));
    assert.equal(r.action, "search");
    assert.equal(r.stub.decomposePrompts.length, 1);
    assert.equal(r.state.pendingDecomposition, null);
  });
});

test("DecomposeNode: one sub-query is treated as atomic", async () => {
  await withTmp(async (dir) => {
    const reply = '{"atomic":false,"subQueries":["only"]}';
    const r = await runDecompose(dir, reply, Config.parse({}));
    assert.equal(r.action, "search");
    assert.equal(r.state.pendingDecomposition, null);
  });
});

test("DecomposeNode: skipped without an LLM call when decomposed or --no-decompose", async () => {
  await withTmp(async (dir) => {
    const reply = '{"atomic":false,"subQueries":["s1","s2"]}';
    const decomposed = await runDecompose(
      dir,
      reply,
      Config.parse({}),
      (item) => {
        item.decomposed = true;
      },
    );
    assert.equal(decomposed.action, "search");
    assert.equal(decomposed.stub.decomposePrompts.length, 0);
    assert.equal(decomposed.state.pendingDecomposition, null);

    const off = await runDecompose(
      dir,
      reply,
      Config.parse({decompose: false}),
    );
    assert.equal(off.action, "search");
    assert.equal(off.stub.decomposePrompts.length, 0);
  });
});

test("DecomposeNode: a malformed reply fails loudly and saves nothing pending", async () => {
  await withTmp(async (dir) => {
    await assert.rejects(
      () => runDecompose(dir, "not json", Config.parse({})),
      errmsgMatches(/Parse JSON/),
    );
    const saved = await loadState(dir, "dc");
    assert.equal(saved.pendingDecomposition, null);
    assert.equal(saved.queue.length, 1);
  });
});

// ---- Enqueue ----
test("EnqueueNode: follow-ups keep the parent's rootQuery and are not decomposed", async () => {
  await withTmp(async (dir) => {
    const state = startState("e", ["a"]);
    state.queue = [];
    const p = pending("a", "sum a", []);
    p.item = QueueItem.parse({
      query: "a",
      parentQuery: "",
      parentSummary: "",
      rootQuery: "ROOT",
      decomposed: true,
      splitFrom: "ROOT",
    });
    state.pendingReview = p;
    const shared = makeShared(dir, {state});
    shared.nextQueries = ["x"];
    shared.reviewCommand = "done";
    await new EnqueueNode().run(shared);

    const added = state.queue[0];
    assert.equal(added?.rootQuery, "ROOT");
    assert.equal(added?.decomposed, false);
    assert.equal(added?.splitFrom, "");
  });
});

test("EnqueueNode: enqueues with parent info; duplicates are explored again", async () => {
  await withTmp(async (dir) => {
    const state = startState("e", ["a"]);
    state.queue = [];
    state.pendingReview = pending("a", "sum a", []);
    const shared = makeShared(dir, {state});
    shared.nextQueries = ["a", "new"];
    shared.reviewCommand = "done";
    const action = await new EnqueueNode().run(shared);

    assert.equal(action, "continue");
    assert.deepEqual(
      state.queue.map((q) => q.query),
      ["a", "new"],
    );
    assert.equal(state.queue[1]?.parentQuery, "a");
    assert.equal(state.queue[1]?.parentSummary, "sum a");
    assert.deepEqual([...state.explored], ["a", "new"]);
    assert.equal(state.pendingReview, null);
    const saved = await loadState(dir, "e");
    assert.equal(saved.queue.length, 2);
    assert.equal(saved.pendingReview, null);
    assert.equal(saved.status, "running");
  });
});

test("EnqueueNode: an empty list continues while the queue is non-empty", async () => {
  await withTmp(async (dir) => {
    const state = startState("e", ["a", "b"]);
    state.queue = state.queue.slice(1);
    state.pendingReview = pending("a", "s", []);
    const shared = makeShared(dir, {state});
    shared.nextQueries = [];
    shared.reviewCommand = "done";
    assert.equal(await new EnqueueNode().run(shared), "continue");
    const saved = await loadState(dir, "e");
    assert.equal(saved.status, "running");
    assert.equal(saved.queue.length, 1);
  });
});

test("EnqueueNode: an empty list with an empty queue finishes", async () => {
  await withTmp(async (dir) => {
    const state = startState("e", ["a"]);
    state.queue = [];
    state.pendingReview = pending("a", "s", []);
    const shared = makeShared(dir, {state});
    shared.nextQueries = [];
    shared.reviewCommand = "done";
    assert.equal(await new EnqueueNode().run(shared), "finish");
    assert.equal((await loadState(dir, "e")).status, "reporting");
  });
});

test("EnqueueNode: stop keeps the queue; end empties it and finishes", async () => {
  await withTmp(async (dir) => {
    const state = startState("e", ["a", "b", "c"]);
    state.queue = state.queue.slice(1);
    state.pendingReview = pending("a", "s", []);
    const shared = makeShared(dir, {state});
    shared.nextQueries = [];
    shared.reviewCommand = "done";
    shared.reviewCommand = "stop";
    assert.equal(await new EnqueueNode().run(shared), "continue");
    assert.equal((await loadState(dir, "e")).queue.length, 2);

    state.pendingReview = pending("b", "s", []);
    shared.reviewCommand = "end";
    assert.equal(await new EnqueueNode().run(shared), "finish");
    const saved = await loadState(dir, "e");
    assert.equal(saved.queue.length, 0);
    assert.equal(saved.status, "reporting");
    assert.equal(saved.pendingReview, null);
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
      rootQuery: `q${i}`,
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
    await new InitNode(
      parseCommand(["new", "--query", "a", "--slug", "depth"]),
    ).run(depth);
    assert.equal(depth.state?.config?.breadthFirst, false);

    const breadth = makeShared(dir);
    await new InitNode(
      parseCommand([
        "new",
        "--query",
        "a",
        "--slug",
        "breadth",
        "--breadth-first",
      ]),
    ).run(breadth);
    assert.equal(breadth.state?.config?.breadthFirst, true);
  });
});

test("InitNode: decompose flags are saved on new and override on resume", async () => {
  await withTmp(async (dir) => {
    const first = makeShared(dir);
    await new InitNode(
      parseCommand([
        "new",
        "--query",
        "a",
        "--slug",
        "d",
        "--max-sub-queries",
        "3",
      ]),
    ).run(first);
    assert.equal(first.state?.config?.decompose, true);
    assert.equal(first.state?.config?.maxSubQueries, 3);

    const second = makeShared(dir);
    await new InitNode(
      parseCommand(["resume", "d", "--no-decompose", "--max-sub-queries", "5"]),
    ).run(second);
    assert.equal(second.state?.config?.decompose, false);
    assert.equal(second.state?.config?.maxSubQueries, 5);
    const saved = await loadState(dir, "d");
    assert.equal(saved.config.decompose, false);
    assert.equal(saved.config.maxSubQueries, 5);
  });
});

test("EnqueueNode: depth-first puts new queries first, breadth-first last", async () => {
  for (const breadthFirst of [false, true]) {
    await withTmp(async (dir) => {
      const config = Config.parse({breadthFirst});
      const state = startState("e", ["a", "b"], config);
      state.queue = state.queue.slice(1);
      state.pendingReview = pending("a", "sum a", []);
      const shared = makeShared(dir, {state});
      shared.nextQueries = ["a1", "a2"];
      shared.reviewCommand = "done";
      assert.equal(await new EnqueueNode().run(shared), "continue");
      assert.deepEqual(
        state.queue.map((q) => q.query),
        breadthFirst ? ["b", "a1", "a2"] : ["a1", "a2", "b"],
      );
      assert.equal(state.queue.find((q) => q.query === "a2")?.parentQuery, "a");
    });
  }
});
