#!/usr/bin/env node

import {spawn} from "node:child_process";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {assert, attempt, errstr, str, Trace, tryCatch} from "unhappy";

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
  const fmsg = (...m) => `[biomeFormat] ${m.join("; ")}`;
  const trc = Trace.new();
  trc.push("cwd", rootDir);

  const lintCode = await attempt(fmsg("Run biome lint", trc), () =>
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
      ],
      rootDir,
    ),
  );
  assert(
    lintCode === 0,
    fmsg("biome lint failed", `exitCode=${str(lintCode)}`),
  );

  // const formatCode = await attempt(fmsg("Run biome format", trc), () =>
  //   runCommand(
  //     "pnpm",
  //     ["exec", "biome", "format", "--write", "**/*.{js,ts}"],
  //     rootDir,
  //   ),
  // );
  // assert(
  //   formatCode === 0,
  //   fmsg("biome format failed", `exitCode=${str(formatCode)}`),
  // );
}

async function prettierFormat() {
  const fmsg = (...m) => `[prettierFormat] ${m.join("; ")}`;
  const trc = Trace.new();
  trc.push("cwd", rootDir);

  const exitCode = await attempt(fmsg("Run prettier", trc), () =>
    runCommand(
      "pnpm",
      ["exec", "prettier", "--write", "**/*.{js,ts,md}"],
      rootDir,
    ),
  );
  assert(exitCode === 0, fmsg("prettier failed", `exitCode=${str(exitCode)}`));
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
    console.error(errstr(rs.error));
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run();
}
