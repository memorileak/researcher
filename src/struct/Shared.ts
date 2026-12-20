import type {ReviewCommand} from "../lib/review.js";
import type {Env} from "./Env.js";
import type {QueueItem} from "./QueueItem.js";
import type {ResearchState} from "./ResearchState.js";
import type {SearchResult} from "./SearchResult.js";

export type FetchFn = typeof fetch;
export type AskFn = (prompt: string) => Promise<string>;

export class Shared {
  state: ResearchState | undefined;
  env: Env | undefined;
  fetchFn: FetchFn | undefined;
  ask: AskFn | undefined;
  baseDir: string | undefined;
  current: QueueItem | undefined;
  results: SearchResult[] | undefined;
  nextQueries: string[] | undefined;
  reviewCommand: ReviewCommand | undefined;

  static new(): Shared {
    const o = new Shared();
    o.state = undefined;
    o.env = undefined;
    o.fetchFn = undefined;
    o.ask = undefined;
    o.baseDir = undefined;
    o.current = undefined;
    o.results = undefined;
    o.nextQueries = undefined;
    o.reviewCommand = undefined;
    return o;
  }
}
