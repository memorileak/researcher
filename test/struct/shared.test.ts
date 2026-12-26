import assert from "node:assert/strict";
import {test} from "node:test";
import {Shared} from "../../src/struct/Shared.js";
import {
  needAsk,
  needBaseDir,
  needCurrent,
  needEnv,
  needFetch,
  needState,
} from "../../src/lib/shared.js";

test("Shared.new is zero-valued and need* helpers reject it", () => {
  const s = Shared.new();
  assert.equal(s.baseDir, "");
  assert.deepEqual(s.nextQueries, []);
  assert.equal(s.reviewCommand, "");
  assert.equal(s.fetchFn, undefined);
  assert.equal(s.state, null);
  assert.equal(s.env, null);
  assert.equal(s.current, null);
  assert.throws(() => needEnv(s), /No env in shared/);
  assert.throws(() => needCurrent(s), /No current item/);
  assert.throws(() => needState(s), /No state in shared/);
  assert.throws(() => needBaseDir(s), /No baseDir in shared/);
  assert.throws(() => needFetch(s), /No fetchFn in shared/);
  assert.throws(() => needAsk(s), /No ask in shared/);
});
