#!/usr/bin/env node

// Lists `assert(...)` calls in src/**/*.ts (excluding *.test.ts) whose
// condition (2nd argument) is compound (`&&` or `||`). Such a condition must be
// extracted into a function named by intent. Exit code 0: none; 1: violations.

import {readdir, readFile} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {attempt, errmsg, tracer, tryCatch} from "unhappy";

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const srcDir = path.join(rootDir, "src");

/**
 * @typedef {{file: string, line: number, text: string}} Violation
 */

async function main() {
  const files = await listSourceFiles();
  const found = [];
  for (const file of files) {
    found.push(...(await checkFile(file)));
  }
  report(found);
  return found.length === 0 ? 0 : 1;
}

// ======== Steps ========
/** @returns {Promise<string[]>} */
async function listSourceFiles() {
  const {at} = tracer("listSourceFiles", {srcDir});
  const names = await attempt(at("Read src dir"), () =>
    readdir(srcDir, {recursive: true}),
  );
  return names
    .filter((n) => n.endsWith(".ts") && !n.endsWith(".test.ts"))
    .sort()
    .map((n) => path.join(srcDir, n));
}

/** @returns {Promise<Violation[]>} */
async function checkFile(file) {
  const {at} = tracer("checkFile", {file});
  const source = await attempt(at("Read file"), () => readFile(file, "utf8"));
  const rel = path.relative(rootDir, file);
  return findCompoundAsserts(source).map((v) => ({file: rel, ...v}));
}

function report(violations) {
  for (const v of violations) {
    console.error(`${v.file}:${v.line}: compound assert condition: ${v.text}`);
  }
  if (violations.length > 0) {
    console.error(
      `${violations.length} violation(s): move the condition into a function named by intent.`,
    );
  }
}

// ======== Scanner ========
/**
 * @param {string} source
 * @returns {{line: number, text: string}[]}
 */
export function findCompoundAsserts(source) {
  const code = blankNonCode(source);
  const found = [];
  const calls = code.matchAll(/(?<![.\w$])assert\s*\(/g);
  for (const call of calls) {
    if (isDeclaration(code, call.index)) {
      continue;
    }
    const arg = secondArgRange(code, call.index + call[0].length);
    if (arg === null || !/&&|\|\|/.test(code.slice(arg.start, arg.end))) {
      continue;
    }
    found.push({
      line: lineOf(source, arg.start),
      text: source.slice(arg.start, arg.end).trim().replace(/\s+/g, " "),
    });
  }
  return found;
}

function isDeclaration(code, index) {
  return /function\s+$/.test(code.slice(Math.max(0, index - 20), index));
}

/**
 * Range of the 2nd top-level argument; `from` is just after the opening paren.
 * Returns null when the call has no 2nd argument or is not closed.
 */
function secondArgRange(code, from) {
  let depth = 1;
  let argIndex = 0;
  let start = -1;
  for (let i = from; i < code.length; i++) {
    const ch = code[i];
    if ("([{".includes(ch)) {
      depth++;
    } else if (")]}".includes(ch)) {
      depth--;
      if (depth === 0) {
        return start >= 0 && argIndex === 1 ? {start, end: i} : null;
      }
    } else if (ch === "," && depth === 1) {
      if (argIndex === 1) {
        return {start, end: i};
      }
      argIndex++;
      start = i + 1;
    }
  }
  return null;
}

function lineOf(source, index) {
  const lead = source.slice(index).match(/^\s*/)[0].length;
  return source.slice(0, index + lead).split("\n").length;
}

// Replace comment and string contents with spaces, keeping newlines and length.
function blankNonCode(source) {
  const out = source.split("");
  let i = 0;
  while (i < source.length) {
    const end = nonCodeEnd(source, i);
    if (end === i) {
      i++;
      continue;
    }
    for (let j = i; j < end; j++) {
      out[j] = source[j] === "\n" ? "\n" : " ";
    }
    i = end;
  }
  return out.join("");
}

// If a comment/string/template starts at i, return the index after it; else i.
function nonCodeEnd(source, i) {
  const two = source.slice(i, i + 2);
  if (two === "//") {
    const nl = source.indexOf("\n", i);
    return nl === -1 ? source.length : nl;
  }
  if (two === "/*") {
    const close = source.indexOf("*/", i + 2);
    return close === -1 ? source.length : close + 2;
  }
  const ch = source[i];
  if (ch === '"' || ch === "'" || ch === "`") {
    return quoteEnd(source, i, ch);
  }
  return i;
}

function quoteEnd(source, i, quote) {
  let j = i + 1;
  while (j < source.length && source[j] !== quote) {
    j += source[j] === "\\" ? 2 : 1;
  }
  return j + 1;
}

// ======== Entry point ========
async function run() {
  const rs = await tryCatch(main);
  if (rs.error) {
    console.error(errmsg(rs.error));
    process.exit(1);
  }
  process.exit(rs.data);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run();
}
