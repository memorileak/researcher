import {Node} from "../lib/pocketflow.js";
import {needBaseDir, needSlug, needState} from "../lib/shared.js";
import {reportPath} from "../lib/store.js";
import type {Shared} from "../struct/Shared.js";

export class EndNode extends Node<Shared> {
  async post(shared: Shared): Promise<undefined> {
    const file = reportPath(needBaseDir(shared), needSlug(needState(shared)));
    console.log(`\nReport: ${file}`);
    return undefined;
  }
}
