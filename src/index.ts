#!/usr/bin/env node

import {errmsg, attempt, attemptSync, tracer, tryCatch} from "unhappy";
import {buildResearchFlow} from "./flow/research-flow.js";
import {createAsk} from "./lib/cli.js";
import {parseWith} from "./lib/zod-parse.js";
import {parseCommand, USAGE} from "./struct/Command.js";
import {Env} from "./struct/Env.js";
import {Shared} from "./struct/Shared.js";

const DATA_DIR = "data";

async function main(): Promise<void> {
  const {at} = tracer("main");
  const command = attemptSync(at("Parse arguments"), () =>
    parseCommand(process.argv.slice(2)),
  );
  const env = parseWith(at("Parse environment"), Env, process.env);

  const {ask, close} = createAsk();
  const shared = Shared.new();
  shared.env = env;
  shared.fetchFn = fetch;
  shared.ask = ask;
  shared.baseDir = DATA_DIR;

  const rs = await tryCatch(() =>
    attempt(at("Run research flow"), () =>
      buildResearchFlow(command).run(shared),
    ),
  );
  close();
  if (rs.error) {
    throw rs.error;
  }
}

async function run(): Promise<void> {
  const rs = await tryCatch(main);
  if (rs.error === null) {
    return;
  }

  console.error(errmsg(rs.error));
  if (isUsageError(rs.error)) {
    console.error(`\n${USAGE}`);
  }
  process.exit(1);
}

function isUsageError(error: Error): boolean {
  return errmsg(error).includes("<Parse arguments>");
}

run();
