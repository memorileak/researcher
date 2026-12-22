import {assert, Trace} from "unhappy";
import {Node} from "../lib/pocketflow.js";
import {needState} from "../lib/shared.js";
import type {Shared} from "../struct/Shared.js";

export class PickQueryNode extends Node<Shared> {
  async post(shared: Shared): Promise<undefined> {
    const fmsg = (...m: (string | Trace)[]) =>
      `[PickQueryNode.post] ${m.join("; ")}`;
    const queue = needState(shared).queue;
    const item = queue.shift();
    assert(item !== undefined, fmsg("Queue is empty"));

    shared.current = item;
    shared.results = [];
    shared.nextQueries = [];
    shared.reviewCommand = "";
    console.log(`\nExploring: ${item.query}`);
    return undefined;
  }
}
