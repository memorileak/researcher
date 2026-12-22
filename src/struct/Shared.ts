import type {ReviewCommand} from "../lib/review.js";
import {Env} from "./Env.js";
import {QueueItem} from "./QueueItem.js";
import {ResearchState} from "./ResearchState.js";
import type {SearchResult} from "./SearchResult.js";

export type FetchFn = typeof fetch;
export type AskFn = (prompt: string) => Promise<string>;

export class Shared {
  state: ResearchState;
  env: Env;
  fetchFn: FetchFn | undefined;
  ask: AskFn | undefined;
  baseDir: string;
  current: QueueItem;
  results: SearchResult[];
  nextQueries: string[];
  reviewCommand: ReviewCommand | "";

  constructor() {
    this.state = ResearchState.new();
    this.env = Env.new();
    this.fetchFn = undefined;
    this.ask = undefined;
    this.baseDir = "";
    this.current = QueueItem.new();
    this.results = [];
    this.nextQueries = [];
    this.reviewCommand = "";
  }

  static new(): Shared {
    return new Shared();
  }
}
