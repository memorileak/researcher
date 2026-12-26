import {assert, tracer} from "unhappy";
import {Node} from "../lib/pocketflow.js";
import {needState} from "../lib/shared.js";
import type {Shared} from "../struct/Shared.js";

export class PickQueryNode extends Node<Shared> {
  async post(shared: Shared): Promise<undefined> {
    const {at} = tracer("PickQueryNode.post");
    const queue = needState(shared).queue;
    const item = queue.shift();
    assert(at("Check queue"), item !== undefined, "Queue is empty");

    shared.current = item;
    shared.results = [];
    shared.nextQueries = [];
    shared.reviewCommand = "";
    console.log(`\nExploring: ${item.query}`);
    return undefined;
  }
}
