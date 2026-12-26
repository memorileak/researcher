import assert from "node:assert/strict";
import {test} from "node:test";
import {parseCommand, USAGE} from "../../src/struct/Command.js";
import {Config} from "../../src/struct/Config.js";

test("Command: new with repeated --query, slug and params", () => {
  const c = parseCommand([
    "new",
    "--query",
    "a",
    "--query",
    " b ",
    "--slug",
    "s",
    "--search-top-k",
    "3",
  ]);
  assert.equal(c.kind, "new");
  assert.deepEqual(c.queries, ["a", "b"]);
  assert.equal(c.slug, "s");
  assert.deepEqual(c.overrides, {searchTopK: 3});
});

test("Command: resume takes a slug and param overrides", () => {
  const c = parseCommand(["resume", "my-slug", "--max-summary-words", "100"]);
  assert.equal(c.kind, "resume");
  assert.equal(c.slug, "my-slug");
  assert.deepEqual(c.overrides, {maxSummaryWords: 100});
});

test("Command: rejects bad input", () => {
  const bad: string[][] = [
    [],
    ["nope"],
    ["new"],
    ["new", "--query", " "],
    ["new", "--query", "a", "extra"],
    ["new", "--query", "a", "--unknown", "1"],
    ["resume"],
    ["resume", "a", "b"],
    ["resume", "a", "--query", "x"],
    ["resume", "a", "--slug", "x"],
  ];
  for (const argv of bad) {
    assert.throws(() => parseCommand(argv), Error, argv.join(" "));
  }
  assert.throws(() => parseCommand("x"), /not a string array/);
});

test("Command: non-numeric param is rejected, out-of-range param fails in Config", () => {
  assert.throws(
    () => parseCommand(["new", "--query", "a", "--search-top-k", "abc"]),
    /searchTopK must be a number/,
  );
  const c = parseCommand(["new", "--query", "a", "--search-top-k", "0"]);
  assert.throws(() => Config.parse(c.overrides), /searchTopK/);
});

test("Command: --enrich and --no-enrich become an enrich override", () => {
  const base = ["new", "--query", "a"];
  assert.deepEqual(parseCommand([...base, "--no-enrich"]).overrides, {
    enrich: false,
  });
  assert.deepEqual(parseCommand([...base, "--enrich"]).overrides, {
    enrich: true,
  });
  assert.deepEqual(
    parseCommand([...base, "--max-background-words", "50"]).overrides,
    {maxBackgroundWords: 50},
  );
  assert.throws(
    () => parseCommand([...base, "--enrich", "--no-enrich"]),
    /conflict/,
  );
  assert.equal(Config.parse({}).enrich, true);
  assert.throws(() => Config.parse({enrich: "no"}), /enrich/);
});

test("Command: --breadth-first is an override on new and fails on resume", () => {
  const base = ["new", "--query", "a"];
  assert.deepEqual(parseCommand(base).overrides, {});
  assert.deepEqual(parseCommand([...base, "--breadth-first"]).overrides, {
    breadthFirst: true,
  });
  assert.throws(
    () => parseCommand(["resume", "s", "--breadth-first"]),
    /breadth-first/,
  );
  assert.match(USAGE, /--breadth-first/);
});

test("Command: decompose flags and --max-sub-queries are overrides on new and resume", () => {
  const base = ["new", "--query", "a"];
  assert.deepEqual(parseCommand(base).overrides, {});
  assert.deepEqual(parseCommand([...base, "--decompose"]).overrides, {
    decompose: true,
  });
  assert.deepEqual(parseCommand([...base, "--no-decompose"]).overrides, {
    decompose: false,
  });
  assert.deepEqual(parseCommand(["resume", "s", "--no-decompose"]).overrides, {
    decompose: false,
  });
  assert.deepEqual(
    parseCommand([...base, "--max-sub-queries", "4"]).overrides,
    {maxSubQueries: 4},
  );
  assert.deepEqual(
    parseCommand(["resume", "s", "--max-sub-queries", "4"]).overrides,
    {maxSubQueries: 4},
  );
  assert.throws(
    () => parseCommand([...base, "--decompose", "--no-decompose"]),
    /conflict/,
  );
  assert.throws(
    () =>
      Config.parse(parseCommand([...base, "--max-sub-queries", "0"]).overrides),
    /maxSubQueries/,
  );
  assert.match(USAGE, /--decompose \| --no-decompose/);
  assert.match(USAGE, /--max-sub-queries/);
});

test("Command: new without --slug leaves slug empty", () => {
  assert.equal(parseCommand(["new", "--query", "q"]).slug, "");
});
