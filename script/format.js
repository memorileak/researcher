#!/usr/bin/env node

import {spawn} from "node:child_process";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {assert, attempt, errmsg, tracer, tryCatch} from "unhappy";

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

async function main() {
  await biomeFormat();
  await prettierFormat();
}

// ======== Steps ========
async function biomeFormat() {
  const {at, note} = tracer("biomeFormat", {cwd: rootDir});

  const lintCode = await attempt(at("Run biome lint"), () =>
    runCommand(
      "pnpm",
      [
        "exec",
        "biome",
        "lint",
        "--write",
        "--unsafe",
        "--only=style/useBlockStatements",
        "./script",
        "./src",
        "./test",
      ],
      rootDir,
    ),
  );
  note({lintCode});
  assert(at("Check biome lint exit code"), lintCode === 0, "biome lint failed");
}

async function prettierFormat() {
  const {at, note} = tracer("prettierFormat", {cwd: rootDir});

  const exitCode = await attempt(at("Run prettier"), () =>
    runCommand(
      "pnpm",
      ["exec", "prettier", "--write", "**/*.{js,ts,md}"],
      rootDir,
    ),
  );
  note({exitCode});
  assert(at("Check prettier exit code"), exitCode === 0, "prettier failed");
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
