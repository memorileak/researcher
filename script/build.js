#!/usr/bin/env node

import {spawn} from "node:child_process";
import {rm} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {assert, attempt, errmsg, tracer, tryCatch} from "unhappy";

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const distDir = path.join(rootDir, "dist");
const distTestDir = path.join(rootDir, "dist-test");

async function main() {
  await removeDist();
  await compile("tsconfig.json");
  await compile("tsconfig.test.json");
}

// ======== Steps ========
async function removeDist() {
  const {at} = tracer("removeDist", {distDir, distTestDir});

  await attempt(at("Remove dist"), () =>
    rm(distDir, {recursive: true, force: true}),
  );
  await attempt(at("Remove dist-test"), () =>
    rm(distTestDir, {recursive: true, force: true}),
  );
}

async function compile(project) {
  const {at, note} = tracer("compile", {cwd: rootDir, project});

  const exitCode = await attempt(at("Run tsc"), () =>
    runCommand("pnpm", ["exec", "tsc", "-p", project], rootDir),
  );
  note({exitCode});
  assert(at("Check tsc exit code"), exitCode === 0, "tsc failed");
}

// ======== Helpers ========
function runCommand(command, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: ["ignore", "inherit", "inherit"],
    });
    child.on("error", reject);
    child.on("exit", resolve);
  });
}

// ======== Entry point ========
async function run() {
  const rs = await tryCatch(main);
  if (rs.error) {
    console.error(errmsg(rs.error));
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run();
}
