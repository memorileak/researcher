#!/usr/bin/env node

import {errmsg, attempt, attemptSync, Trace, tryCatch} from "unhappy";
import {buildResearchFlow} from "./flow/researchFlow.js";
import {createAsk} from "./lib/cli.js";
import {Command, USAGE} from "./struct/Command.js";
import {Env} from "./struct/Env.js";
import {Shared} from "./struct/Shared.js";

const DATA_DIR = "data";

async function main(): Promise<void> {
  const fmsg = (...m: (string | Trace)[]) => `[main] ${m.join("; ")}`;
  const command = attemptSync(fmsg("Parse arguments"), () =>
    Command.parse(process.argv.slice(2)),
  );
  const env = attemptSync(fmsg("Parse environment"), () =>
    Env.parse(process.env),
  );

  const {ask, close} = createAsk();
  const shared = Shared.new();
  shared.env = env;
  shared.fetchFn = fetch;
  shared.ask = ask;
  shared.baseDir = DATA_DIR;

  const rs = await tryCatch(() =>
    attempt(fmsg("Run research flow"), () =>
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
  return error.message.includes("Parse arguments");
}

run();
