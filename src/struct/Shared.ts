import type {ReviewCommand} from "../lib/review.js";
import type {Env} from "./Env.js";
import type {QueueItem} from "./QueueItem.js";
import type {ResearchState} from "./ResearchState.js";
import type {SearchResult} from "./SearchResult.js";

export type FetchFn = typeof fetch;
export type AskFn = (prompt: string) => Promise<string>;

export class Shared {
  state: ResearchState | null;
  env: Env | null;
  fetchFn: FetchFn | undefined;
  ask: AskFn | undefined;
  baseDir: string;
  current: QueueItem | null;
  results: SearchResult[];
  nextQueries: string[];
  reviewCommand: ReviewCommand | "";

  constructor() {
    this.state = null;
    this.env = null;
    this.fetchFn = undefined;
    this.ask = undefined;
    this.baseDir = "";
    this.current = null;
    this.results = [];
    this.nextQueries = [];
    this.reviewCommand = "";
  }

  static new(): Shared {
    return new Shared();
  }
}
