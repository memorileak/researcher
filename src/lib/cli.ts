import {createInterface} from "node:readline/promises";
import type {AskFn} from "../struct/Shared.js";

export function createAsk(): {ask: AskFn; close: () => void} {
  const rl = createInterface({input: process.stdin, output: process.stdout});
  return {
    ask: (prompt) => rl.question(`${prompt}\n> `),
    close: () => rl.close(),
  };
}
