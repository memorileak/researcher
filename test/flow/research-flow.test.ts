import assert from "node:assert/strict";
import {readFile, writeFile} from "node:fs/promises";
import {test} from "node:test";
import {
  makeShared,
  startState,
  stubFetch,
  summaryReply,
  withTmp,
  errmsgMatches,
} from "../test-util.js";
import type {Stub} from "../test-util.js";
import {
  loadState,
  reportPath,
  reviewPath,
  saveState,
} from "../../src/lib/store.js";
import {parseCommand} from "../../src/struct/Command.js";
import {Config} from "../../src/struct/Config.js";
import {Finding} from "../../src/struct/Finding.js";
import {PendingReview} from "../../src/struct/PendingReview.js";
import {QueueItem} from "../../src/struct/QueueItem.js";
import type {AskFn} from "../../src/struct/Shared.js";
import {buildResearchFlow} from "../../src/flow/research-flow.js";

const LONG = Array.from({length: 150}, () => "word").join(" ");

function recommend(prompt: string): string {
  const recs: Record<string, string[]> = {a: ["x"], x: [], b: ["y"]};
  const m = /Current query: (.+)/.exec(prompt);
  const q = m?.[1] ?? "";
  return summaryReply(`summary of ${q}`, recs[q] ?? []);
}

function llm(prompt: string): string {
  return prompt.includes("Current query:") ? recommend(prompt) : "REPORT BODY";
}

type Scripted = (n: number, file: string) => Promise<void>;

function scriptedAsk(dir: string, slug: string, script: Scripted): AskFn {
  let n = 0;
  return async (prompt) => {
    if (!prompt.includes("recommended queries")) {
      return "done";
    }
    n += 1;
    await script(n, reviewPath(dir, slug));
    return "done";
  };
}

async function run(
  dir: string,
  argv: string[],
  stub: Stub,
  ask: AskFn,
  contextTokens?: number,
) {
  const shared = makeShared(dir, {
    fetchFn: stub.fetchFn,
    ask,
    ...(contextTokens === undefined ? {} : {contextTokens}),
  });
  await buildResearchFlow(parseCommand(argv)).run(shared);
  return shared;
}

test("flow: two iterations to a report with Sources", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(llm);
    const ask = scriptedAsk(dir, "s", async () => {});
    await run(dir, ["new", "--query", "a", "--slug", "s"], stub, ask);

    assert.deepEqual(stub.braveQueries, ["a", "x"]);
    const report = await readFile(reportPath(dir, "s"), "utf8");
    assert.match(report, /^REPORT BODY/);
    assert.match(report, /### a\n- \[T a\]\(https:\/\/x\/a\)/);
    assert.match(report, /### x\n- \[T x\]/);
    const saved = await loadState(dir, "s");
    assert.equal(saved.status, "done");
    assert.equal(saved.findings.length, 2);
    assert.deepEqual([...saved.explored], ["a", "x"]);
  });
});

test("flow: second prompt carries the parent query and summary", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(llm);
    await run(
      dir,
      ["new", "--query", "a", "--slug", "s"],
      stub,
      scriptedAsk(dir, "s", async () => {}),
    );
    const first = stub.llmPrompts[0] ?? "";
    const second = stub.llmPrompts[1] ?? "";
    assert.match(first, /no parent/);
    assert.match(second, /Parent query: a/);
    assert.match(second, /summary of a/);
    assert.match(second, /- a\n- x/);
  });
});

test("flow: an empty list keeps exploring queued queries until the queue is empty", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(llm);
    const ask = scriptedAsk(dir, "s", (_n, file) =>
      writeFile(file, "# nothing\n"),
    );
    await run(
      dir,
      ["new", "--query", "a", "--query", "b", "--slug", "s"],
      stub,
      ask,
    );

    assert.deepEqual(stub.braveQueries, ["a", "b"]);
    const saved = await loadState(dir, "s");
    assert.equal(saved.status, "done");
    assert.equal(saved.queue.length, 0);
    assert.equal(saved.findings.length, 2);
    assert.match(await readFile(reportPath(dir, "s"), "utf8"), /## Sources/);
  });
});

test("flow: user edits are honored and duplicates are explored again", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(llm);
    const ask = scriptedAsk(dir, "s", async (n, file) => {
      if (n === 1) {
        await writeFile(file, "a\n# skip\n");
      }
      if (n === 2) {
        await writeFile(file, "");
      }
    });
    await run(dir, ["new", "--query", "a", "--slug", "s"], stub, ask);

    assert.deepEqual(stub.braveQueries, ["a", "a"]);
    const saved = await loadState(dir, "s");
    assert.equal(saved.findings.length, 2);
    assert.deepEqual([...saved.explored], ["a"]);
  });
});

test("flow: crash during review resumes at review without repeating calls", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(llm);
    const crash = scriptedAsk(dir, "s", async () => {
      throw new Error("interrupted");
    });
    await assert.rejects(
      () => run(dir, ["new", "--query", "a", "--slug", "s"], stub, crash),
      /interrupted/,
    );
    const mid = await loadState(dir, "s");
    assert.notEqual(mid.pendingReview, null);
    assert.equal(stub.braveQueries.length, 1);

    const ok = scriptedAsk(dir, "s", async () => {});
    await run(dir, ["resume", "s"], stub, ok);
    assert.deepEqual(stub.braveQueries, ["a", "x"]);
    const summaries = stub.llmPrompts.filter((p) =>
      p.includes("Current query:"),
    );
    assert.equal(summaries.length, 2); // a once, x once
    assert.equal((await loadState(dir, "s")).status, "done");
  });
});

test("flow: crash during summarize re-runs only the in-flight query", async () => {
  await withTmp(async (dir) => {
    let fail = true;
    const stub = stubFetch((p) => {
      if (fail) {
        throw new Error("llm down");
      }
      return llm(p);
    });
    await assert.rejects(
      () =>
        run(
          dir,
          ["new", "--query", "a", "--slug", "s"],
          stub,
          async () => "done",
        ),
      /llm down/,
    );
    const mid = await loadState(dir, "s");
    assert.equal(mid.queue.length, 1);
    assert.equal(mid.findings.length, 0);

    fail = false;
    await run(
      dir,
      ["resume", "s"],
      stub,
      scriptedAsk(dir, "s", async () => {}),
    );
    assert.equal((await loadState(dir, "s")).findings.length, 2);
  });
});

test("flow: resume from a saved pendingReview skips search and LLM summary", async () => {
  await withTmp(async (dir) => {
    const state = startState("s", ["a"]);
    state.queue = [];
    const p = PendingReview.parse({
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
        summary: "saved summary",
        background: "",
        results: [{title: "T", url: "https://u", snippets: []}],
        recommendedQueries: ["x"],
      },
    });
    state.findings = [p.finding];
    state.explored = ["a"];
    state.pendingReview = p;
    await saveState(dir, state);

    const stub = stubFetch(llm);
    const ask = scriptedAsk(dir, "s", (_n, file) => writeFile(file, ""));
    await run(dir, ["resume", "s"], stub, ask);
    assert.deepEqual(stub.braveQueries, []);
    assert.equal(stub.llmPrompts.length, 1); // report only
    assert.match(await readFile(reportPath(dir, "s"), "utf8"), /### a/);
  });
});

test("flow: resuming a finished research makes no API calls", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(llm);
    const ask = scriptedAsk(dir, "s", async () => {});
    await run(dir, ["new", "--query", "a", "--slug", "s"], stub, ask);
    const before = await readFile(reportPath(dir, "s"), "utf8");
    const calls = stub.braveQueries.length + stub.llmPrompts.length;

    await run(dir, ["resume", "s"], stub, async () => {
      throw new Error("must not ask");
    });
    assert.equal(stub.braveQueries.length + stub.llmPrompts.length, calls);
    assert.equal(await readFile(reportPath(dir, "s"), "utf8"), before);
  });
});

test("flow: a done research without a report regenerates it", async () => {
  await withTmp(async (dir) => {
    const state = startState("s", ["a"]);
    state.queue = [];
    state.status = "done";
    state.findings = [
      Finding.parse({
        query: "a",
        parentQuery: "",
        rootQuery: "a",
        summary: "s",
        background: "",
        results: [],
        recommendedQueries: [],
      }),
    ];
    await saveState(dir, state);
    const stub = stubFetch(llm);
    await run(dir, ["resume", "s"], stub, async () => "done");
    assert.match(await readFile(reportPath(dir, "s"), "utf8"), /REPORT BODY/);
  });
});

test("flow: a large set of summaries goes through map-reduce", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch((p) => {
      if (p.includes("condensing")) {
        return "short";
      }
      if (p.includes("Current query:")) {
        const q = /Current query: (.+)/.exec(p)?.[1];
        return summaryReply(LONG, q === "a" ? ["x", "y", "z", "w", "v"] : []);
      }
      return "FINAL";
    });
    const ask = scriptedAsk(dir, "s", async () => {});
    // report budget = 2200 - 15 - 1000 = 1185 tokens; 6 summaries ~ 225 tokens each
    const flags = [
      "--max-final-report-words",
      "10",
      "--max-summary-words",
      "100",
      "--max-context-tokens",
      "1024",
    ];
    await run(
      dir,
      ["new", "--query", "a", "--slug", "s", ...flags],
      stub,
      ask,
      2200,
    );
    const maps = stub.llmPrompts.filter((p) => p.includes("condensing"));
    assert.ok(maps.length >= 2, `maps=${maps.length}`);
    assert.match(await readFile(reportPath(dir, "s"), "utf8"), /^FINAL/);
  });
});

test("flow: a context too small for the report fails at startup", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(llm);
    await assert.rejects(
      () =>
        run(
          dir,
          ["new", "--query", "a", "--slug", "s"],
          stub,
          async () => "done",
          500,
        ),
      /too small/,
    );
    assert.equal(stub.braveQueries.length, 0);
    await assert.rejects(
      () => loadState(dir, "s"),
      errmsgMatches(/Read state file/),
    );
  });
});

test("flow: snippets reach the prompt and persist in state.json", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(llm);
    await run(
      dir,
      ["new", "--query", "a", "--slug", "s"],
      stub,
      scriptedAsk(dir, "s", async () => {}),
    );
    const summarizePrompt = stub.llmPrompts.find((p) =>
      p.includes("Current query: a"),
    );
    assert.match(summarizePrompt ?? "", /snippet for a/);
    const saved = await loadState(dir, "s");
    assert.deepEqual(saved.findings[0]?.results[0]?.snippets, [
      "snippet for a",
    ]);
  });
});

test("flow: a context too small for the search context fails at startup", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(llm);
    await assert.rejects(
      () =>
        run(
          dir,
          [
            "new",
            "--query",
            "a",
            "--slug",
            "s",
            "--max-final-report-words",
            "10",
          ],
          stub,
          async () => "done",
          5000,
        ),
      /too small for the search context/,
    );
    assert.equal(stub.braveQueries.length, 0);
    await assert.rejects(
      () => loadState(dir, "s"),
      errmsgMatches(/Read state file/),
    );
  });
});

function enrichedLlm(prompt: string): string {
  if (!prompt.includes("Current query:")) {
    return "REPORT BODY";
  }
  const q = /Current query: (.+)/.exec(prompt)?.[1] ?? "";
  return summaryReply(
    `summary of ${q}`,
    q === "a" ? ["x"] : [],
    `knowledge about ${q}`,
  );
}

test("flow: enrich on stores background, never passes it to children, labels it in the report prompt", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(enrichedLlm);
    await run(
      dir,
      ["new", "--query", "a", "--slug", "s"],
      stub,
      scriptedAsk(dir, "s", async () => {}),
    );
    const child =
      stub.llmPrompts.find((p) => p.includes("Current query: x")) ?? "";
    assert.match(child, /summary of a/);
    assert.doesNotMatch(child, /knowledge about a/);
    const saved = await loadState(dir, "s");
    assert.equal(saved.findings[0]?.background, "knowledge about a");
    const report =
      stub.llmPrompts.find((p) => p.includes("writing a research report")) ??
      "";
    assert.match(
      report,
      /Background \(model knowledge, not sourced\):\nknowledge about a/,
    );
  });
});

test("flow: --no-enrich omits background everywhere and resume keeps the saved setting", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(llm);
    await run(
      dir,
      ["new", "--query", "a", "--slug", "s", "--no-enrich"],
      stub,
      scriptedAsk(dir, "s", async () => {}),
    );
    assert.ok(stub.llmPrompts.every((p) => !p.includes("background")));
    const saved = await loadState(dir, "s");
    assert.equal(saved.config.enrich, false);
    assert.equal(saved.findings[0]?.background, "");
    const report =
      stub.llmPrompts.find((p) => p.includes("writing a research report")) ??
      "";
    assert.doesNotMatch(
      report,
      /Background \(model knowledge, not sourced\):\n/,
    );
  });
});
function answering(reply: (n: number) => string): AskFn {
  let n = 0;
  return async (prompt) => {
    if (!prompt.includes("recommended queries")) {
      return "done";
    }
    n += 1;
    return reply(n);
  };
}

test("flow: stop adds no queries but queued queries are still explored", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(llm);
    const ask = answering((n) => (n === 1 ? "stop" : "done"));
    await run(
      dir,
      ["new", "--query", "a", "--query", "b", "--slug", "s"],
      stub,
      ask,
    );
    assert.deepEqual(stub.braveQueries, ["a", "b", "y"]);
    assert.equal((await loadState(dir, "s")).status, "done");
  });
});

test("flow: end skips the queue and reports the findings so far", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(llm);
    const ask = answering(() => "end");
    await run(
      dir,
      ["new", "--query", "a", "--query", "b", "--slug", "s"],
      stub,
      ask,
    );
    assert.deepEqual(stub.braveQueries, ["a"]);
    const report = await readFile(reportPath(dir, "s"), "utf8");
    assert.match(report, /REPORT BODY/);
    assert.match(report, /### a/);
    assert.doesNotMatch(report, /### b/);
    const saved = await loadState(dir, "s");
    assert.equal(saved.status, "done");
    assert.equal(saved.queue.length, 0);
  });
});

test("flow: resume after end goes to the report without searching", async () => {
  await withTmp(async (dir) => {
    let fail = true;
    const stub = stubFetch((p) => {
      if (fail && p.includes("writing a research report")) {
        throw new Error("llm down");
      }
      return llm(p);
    });
    await assert.rejects(
      () =>
        run(
          dir,
          ["new", "--query", "a", "--query", "b", "--slug", "s"],
          stub,
          answering(() => "end"),
        ),
      /llm down/,
    );
    const mid = await loadState(dir, "s");
    assert.equal(mid.status, "reporting");
    assert.equal(mid.queue.length, 0);

    fail = false;
    await run(
      dir,
      ["resume", "s"],
      stub,
      answering(() => "done"),
    );
    assert.deepEqual(stub.braveQueries, ["a"]);
    assert.match(await readFile(reportPath(dir, "s"), "utf8"), /REPORT BODY/);
  });
});

const TREE: Record<string, string[]> = {
  A: ["a1", "a2"],
  a1: ["x"],
  P: ["p1"],
};

function treeLlm(prompt: string): string {
  if (!prompt.includes("Current query:")) {
    return "REPORT BODY";
  }
  const q = /Current query: (.+)/.exec(prompt)?.[1] ?? "";
  return summaryReply(`summary of ${q}`, TREE[q] ?? []);
}

test("flow: depth-first explores a subtree before the next initial query", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(treeLlm);
    const ask = scriptedAsk(dir, "s", async () => {});
    await run(
      dir,
      ["new", "--query", "A", "--query", "B", "--slug", "s"],
      stub,
      ask,
    );
    assert.deepEqual(stub.braveQueries, ["A", "a1", "x", "a2", "B"]);
    const a2 = stub.llmPrompts.find((p) => p.includes("Current query: a2"));
    assert.match(a2 ?? "", /Parent query: A/);
    assert.match(a2 ?? "", /summary of A/);
  });
});

test("flow: --breadth-first keeps the FIFO order", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(treeLlm);
    const ask = scriptedAsk(dir, "s", async () => {});
    await run(
      dir,
      ["new", "--query", "A", "--query", "B", "--slug", "s", "--breadth-first"],
      stub,
      ask,
    );
    assert.deepEqual(stub.braveQueries, ["A", "B", "a1", "a2", "x"]);
  });
});

test("flow: depth-first stop backtracks to the next queued query", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(treeLlm);
    let reviews = 0;
    const ask: AskFn = async (prompt) => {
      if (!prompt.includes("recommended queries")) {
        return "done";
      }
      reviews += 1;
      return reviews === 2 ? "stop" : "done";
    };
    await run(
      dir,
      ["new", "--query", "A", "--query", "B", "--slug", "s"],
      stub,
      ask,
    );
    assert.deepEqual(stub.braveQueries, ["A", "a1", "a2", "B"]);
  });
});

test("flow: resume keeps the order saved at the start of the run", async () => {
  await withTmp(async (dir) => {
    const state = startState("s", ["P", "Q"]);
    state.config = Config.parse({breadthFirst: true});
    await saveState(dir, state);
    const stub = stubFetch(treeLlm);
    const ask = scriptedAsk(dir, "s", async () => {});
    await run(dir, ["resume", "s"], stub, ask);
    assert.deepEqual(stub.braveQueries, ["P", "Q", "p1"]);
  });
});

// ---- Decomposition ----
const COMPOUND = "C: one, two, three";
const SUBS = ["s1", "s2", "s3"];
const FOLLOW: Record<string, string[]> = {
  s1: ["f1"],
  s2: ["f2"],
  s3: ["f3"],
};

function splitLlm(prompt: string): string {
  if (!prompt.includes("Current query:")) {
    return "REPORT BODY";
  }
  const q = /Current query: (.+)/.exec(prompt)?.[1] ?? "";
  return summaryReply(`summary of ${q}`, FOLLOW[q] ?? []);
}

function splitDecompose(prompt: string): string {
  const q = /^Query: (.+)$/m.exec(prompt)?.[1] ?? "";
  if (q === COMPOUND) {
    return JSON.stringify({atomic: false, subQueries: SUBS});
  }
  return '{"atomic":true,"subQueries":[]}';
}

test("flow: a compound root is split, never searched, and sub-queries are explored depth-first", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(splitLlm, splitDecompose);
    const ask = scriptedAsk(dir, "s", async () => {});
    await run(dir, ["new", "--query", COMPOUND, "--slug", "s"], stub, ask);

    assert.deepEqual(stub.braveQueries, ["s1", "f1", "s2", "f2", "s3", "f3"]);
    // compound once, then only the follow-ups (sub-queries are never split again)
    assert.equal(stub.decomposePrompts.length, 4);
    assert.match(stub.decomposePrompts[0] ?? "", new RegExp(COMPOUND));
    const saved = await loadState(dir, "s");
    assert.equal(saved.status, "done");
    assert.equal(saved.pendingDecomposition, null);
    assert.equal(saved.findings.length, 6);
    assert.ok(saved.findings.every((f) => f.rootQuery === COMPOUND));
  });
});

test("flow: sub-queries are explored breadth-first with --breadth-first", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(splitLlm, splitDecompose);
    const ask = scriptedAsk(dir, "s", async () => {});
    await run(
      dir,
      ["new", "--query", COMPOUND, "--slug", "s", "--breadth-first"],
      stub,
      ask,
    );
    assert.deepEqual(stub.braveQueries, ["s1", "s2", "s3", "f1", "f2", "f3"]);
  });
});

test("flow: prompts of sub-queries and their follow-ups carry the original question", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(splitLlm, splitDecompose);
    const ask = scriptedAsk(dir, "s", async () => {});
    await run(dir, ["new", "--query", COMPOUND, "--slug", "s"], stub, ask);

    const s1 = stub.llmPrompts.find((p) => p.includes("Current query: s1"));
    assert.match(s1 ?? "", /part of the research question: C: one/);
    assert.doesNotMatch(s1 ?? "", /split from/);
    assert.match(s1 ?? "", /no parent/);
    const f1 = stub.llmPrompts.find((p) => p.includes("Current query: f1"));
    assert.match(f1 ?? "", /part of the research question: C: one/);
    assert.match(f1 ?? "", /Parent query: s1/);
  });
});

test("flow: the edited sub-query list is used", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(splitLlm, splitDecompose);
    const ask: AskFn = async (prompt) => {
      if (prompt.startsWith("Compound query:")) {
        await writeFile(reviewPath(dir, "s"), "s2\ns9\n");
      }
      return "done";
    };
    await run(dir, ["new", "--query", COMPOUND, "--slug", "s"], stub, ask);
    assert.deepEqual(stub.braveQueries.slice(0, 3), ["s2", "f2", "s9"]);
    assert.ok(!stub.braveQueries.includes("s1"));
  });
});

test("flow: crash during the sub-query review resumes there without another decompose call", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(splitLlm, splitDecompose);
    const crash: AskFn = async () => {
      throw new Error("interrupted");
    };
    await assert.rejects(
      () => run(dir, ["new", "--query", COMPOUND, "--slug", "s"], stub, crash),
      /interrupted/,
    );
    const mid = await loadState(dir, "s");
    assert.deepEqual(mid.pendingDecomposition?.subQueries, SUBS);
    assert.equal(mid.queue.length, 0);
    assert.equal(stub.braveQueries.length, 0);
    assert.equal(stub.decomposePrompts.length, 1);

    await run(
      dir,
      ["resume", "s"],
      stub,
      scriptedAsk(dir, "s", async () => {}),
    );
    assert.deepEqual(stub.braveQueries, ["s1", "f1", "s2", "f2", "s3", "f3"]);
    assert.equal(stub.decomposePrompts.length, 4);
    assert.equal((await loadState(dir, "s")).status, "done");
  });
});

test("flow: --no-decompose never calls the decompose LLM", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(splitLlm, splitDecompose);
    const ask = scriptedAsk(dir, "s", async () => {});
    await run(
      dir,
      ["new", "--query", COMPOUND, "--slug", "s", "--no-decompose"],
      stub,
      ask,
    );
    assert.equal(stub.decomposePrompts.length, 0);
    assert.deepEqual(stub.braveQueries, [COMPOUND]);
  });
});

test("flow: stop on the only compound root fails the report with 'No findings to report' and leaves valid state", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(splitLlm, splitDecompose);
    const ask: AskFn = async (prompt) =>
      prompt.startsWith("Compound query:") ? "stop" : "done";
    await assert.rejects(
      () => run(dir, ["new", "--query", COMPOUND, "--slug", "s"], stub, ask),
      /No findings to report/,
    );
    assert.equal(stub.braveQueries.length, 0);
    const saved = await loadState(dir, "s");
    assert.equal(saved.status, "reporting");
    assert.equal(saved.queue.length, 0);
    assert.equal(saved.pendingDecomposition, null);
  });
});

function reportPrompts(stub: Stub): string[] {
  return stub.llmPrompts.filter((p) => p.includes("research notes"));
}

test("flow: the report prompt lists the original question with all findings grouped under it", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(splitLlm, splitDecompose);
    const ask = scriptedAsk(dir, "s", async () => {});
    await run(dir, ["new", "--query", COMPOUND, "--slug", "s"], stub, ask);

    const prompts = reportPrompts(stub);
    assert.equal(prompts.length, 1);
    const p = prompts[0] ?? "";
    assert.match(
      p,
      new RegExp(
        `Original question:\\n<original_questions>\\n1\\. ${COMPOUND}`,
      ),
    );
    const group = `## Notes for the original question: ${COMPOUND}`;
    assert.equal(p.split(group).length, 2);
    const order = ["s1", "f1", "s2", "f2", "s3", "f3"].map((q) =>
      p.indexOf(`### ${q}\n`),
    );
    assert.ok(order.every((i) => i > p.indexOf(group)));
    assert.deepEqual(
      order,
      [...order].sort((x, y) => x - y),
    );
  });
});

test("flow: several roots are grouped per root in command-line order", async () => {
  await withTmp(async (dir) => {
    const stub = stubFetch(splitLlm, splitDecompose);
    const ask = scriptedAsk(dir, "s", async () => {});
    await run(
      dir,
      ["new", "--query", COMPOUND, "--query", "plain", "--slug", "s"],
      stub,
      ask,
    );
    const p = reportPrompts(stub)[0] ?? "";
    assert.match(
      p,
      new RegExp(
        `Original questions:\\n<original_questions>\\n1\\. ${COMPOUND}\\n2\\. plain`,
      ),
    );
    const a = p.indexOf(`## Notes for the original question: ${COMPOUND}`);
    const b = p.indexOf("## Notes for the original question: plain");
    assert.ok(a > 0 && b > a);
    assert.ok(p.indexOf("### plain\n") > b);
    assert.ok(p.indexOf("### f3\n") < b);
  });
});

test("flow: a tiny context forces map-reduce on a decomposed run and keeps the questions", async () => {
  await withTmp(async (dir) => {
    const long = Array.from({length: 200}, () => "w").join(" ");
    const llmLong = (prompt: string): string => {
      if (prompt.includes("Current query:")) {
        const q = /Current query: (.+)/.exec(prompt)?.[1] ?? "";
        return summaryReply(`${q} ${long}`, FOLLOW[q] ?? []);
      }
      return prompt.includes("condensing") ? "short" : "REPORT BODY";
    };
    const stub = stubFetch(llmLong, splitDecompose);
    const ask = scriptedAsk(dir, "s", async () => {});
    await run(
      dir,
      [
        "new",
        "--query",
        COMPOUND,
        "--slug",
        "s",
        "--max-context-tokens",
        "1024",
        "--max-summary-words",
        "10",
        "--max-final-report-words",
        "10",
      ],
      stub,
      ask,
      2100,
    );
    const maps = stub.llmPrompts.filter((p) => p.includes("condensing"));
    assert.ok(maps.length >= 2, `maps=${maps.length}`);
    for (const p of reportPrompts(stub)) {
      assert.match(
        p,
        new RegExp(
          `Original question:\\n<original_questions>\\n1\\. ${COMPOUND}`,
        ),
      );
    }
    assert.match(await readFile(reportPath(dir, "s"), "utf8"), /^REPORT BODY/);
  });
});
