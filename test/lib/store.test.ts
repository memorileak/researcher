import assert from "node:assert/strict";
import {mkdtemp, mkdir, readdir, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {errmsgMatches, startState} from "../test-util.js";
import {Config} from "../../src/struct/Config.js";
import {ResearchState} from "../../src/struct/ResearchState.js";
import {
  assertStateAbsent,
  assertValidSlug,
  loadState,
  saveState,
  slugify,
  statePath,
} from "../../src/lib/store.js";

async function withTmp(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(path.join(tmpdir(), "researcher-"));
  try {
    await fn(dir);
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
}

test("slugify makes a kebab slug with a timestamp suffix", () => {
  const s = slugify("Financing in Development Bank!", new Date(0));
  assert.equal(s, "financing-in-development-bank-0");
  assertValidSlug(s);
});

test("slugify truncates to 50 chars before the suffix", () => {
  const s = slugify("a".repeat(120) + " b", new Date(0));
  assert.equal(s, `${"a".repeat(50)}-0`);
});

test("slugify fails when nothing usable remains", () => {
  assert.throws(() => slugify("!!! ???"), /no usable/);
});

test("assertValidSlug rejects path traversal and bad shapes", () => {
  for (const bad of ["", "../x", "a/b", "A", "a_b", "-a", "a-", "a--b"]) {
    assert.throws(() => assertValidSlug(bad), /Invalid slug/);
  }
  assertValidSlug("ok-slug-1");
});

test("saveState then loadState round-trips", async () => {
  await withTmp(async (dir) => {
    const s = startState("my-slug", ["a", "b"], Config.parse({}));
    await saveState(dir, s);
    const back = await loadState(dir, "my-slug");
    assert.deepEqual(
      JSON.parse(JSON.stringify(back)),
      JSON.parse(JSON.stringify(s)),
    );
  });
});

test("saveState leaves no temp file behind", async () => {
  await withTmp(async (dir) => {
    await saveState(dir, startState("s1", ["a"], Config.parse({})));
    assert.deepEqual(await readdir(path.join(dir, "s1")), ["state.json"]);
  });
});

test("loadState fails with trace on missing and corrupt files", async () => {
  await withTmp(async (dir) => {
    await assert.rejects(
      () => loadState(dir, "nope"),
      errmsgMatches(/Read state file/),
    );
    await mkdir(path.join(dir, "bad"));
    await writeFile(statePath(dir, "bad"), "{not json");
    await assert.rejects(
      () => loadState(dir, "bad"),
      errmsgMatches(/Parse JSON/),
    );
    await writeFile(statePath(dir, "bad"), '{"version":9}');
    await assert.rejects(
      () => loadState(dir, "bad"),
      errmsgMatches(/Parse state/),
    );
  });
});

test("assertStateAbsent fails when state.json exists", async () => {
  await withTmp(async (dir) => {
    await assertStateAbsent(dir, "s2");
    await saveState(dir, startState("s2", ["a"], Config.parse({})));
    await assert.rejects(() => assertStateAbsent(dir, "s2"), /already exists/);
  });
});
