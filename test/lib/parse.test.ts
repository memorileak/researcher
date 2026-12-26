import assert from "node:assert/strict";
import {test} from "node:test";
import {isNonEmptyArray, isObject, isRecord} from "../../src/lib/parse.js";

test("isObject accepts objects and arrays, rejects null and primitives", () => {
  assert.equal(isObject({}), true);
  assert.equal(isObject([]), true);
  assert.equal(isObject(null), false);
  assert.equal(isObject("x"), false);
  assert.equal(isObject(undefined), false);
});

test("isRecord accepts plain objects, rejects arrays, null and primitives", () => {
  assert.equal(isRecord({a: 1}), true);
  assert.equal(isRecord([]), false);
  assert.equal(isRecord(null), false);
  assert.equal(isRecord(3), false);
});

test("isNonEmptyArray requires an array with at least one item", () => {
  assert.equal(isNonEmptyArray([1]), true);
  assert.equal(isNonEmptyArray([]), false);
  assert.equal(isNonEmptyArray("a"), false);
  assert.equal(isNonEmptyArray({length: 1}), false);
});
