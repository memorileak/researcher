#!/usr/bin/env node

import {spawn} from "node:child_process";
import {rm} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {assert, attempt, errstr, str, Trace, tryCatch} from "unhappy";

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const distDir = path.join(rootDir, "dist");

async function main() {
  await removeDist();
  await compile();
}

// ======== Steps ========
async function removeDist() {
  const fmsg = (...m) => `[removeDist] ${m.join("; ")}`;
  const trc = Trace.new();
  trc.push("distDir", distDir);

  await attempt(fmsg("Remove dist", trc), () =>
    rm(distDir, {recursive: true, force: true}),
  );
}

async function compile() {
  const fmsg = (...m) => `[compile] ${m.join("; ")}`;
  const trc = Trace.new();
  trc.push("cwd", rootDir);

  const exitCode = await attempt(fmsg("Run tsc", trc), () =>
    runCommand("pnpm", ["exec", "tsc", "-p", "tsconfig.json"], rootDir),
  );
  assert(exitCode === 0, fmsg("tsc failed", `exitCode=${str(exitCode)}`));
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
