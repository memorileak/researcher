import {assert, attemptSync, Trace} from "unhappy";
import {asRecord, isNonEmptyString, isStringArray} from "../lib/parse.js";
import {Config} from "./Config.js";
import {Finding} from "./Finding.js";
import {PendingDecomposition} from "./PendingDecomposition.js";
import {PendingReview} from "./PendingReview.js";
import {QueueItem} from "./QueueItem.js";

export type ResearchStatus = "running" | "reporting" | "done";

export class ResearchState {
  version: 5 | undefined;
  slug: string | undefined;
  config: Config | undefined;
  queue: QueueItem[] | undefined;
  explored: Set<string> | undefined;
  findings: Finding[] | undefined;
  pendingReview: PendingReview | undefined;
  pendingDecomposition: PendingDecomposition | undefined;
  status: ResearchStatus | undefined;

  static new(): ResearchState {
    const o = new ResearchState();
    o.version = undefined;
    o.slug = undefined;
    o.config = undefined;
    o.queue = undefined;
    o.explored = undefined;
    o.findings = undefined;
    o.pendingReview = undefined;
    o.pendingDecomposition = undefined;
    o.status = undefined;
    return o;
  }

  static start(slug: string, queries: string[], config: Config): ResearchState {
    const o = ResearchState.new();
    o.version = 5;
    o.slug = slug;
    o.config = config;
    o.queue = queries.map((q) => toRootItem(q));
    o.explored = new Set(queries);
    o.findings = [];
    o.pendingReview = undefined;
    o.pendingDecomposition = undefined;
    o.status = "running";
    return o;
  }

  static parse(raw: unknown): ResearchState {
    const fmsg = (...m: (string | Trace)[]) =>
      `[ResearchState.parse] ${m.join("; ")}`;
    const trc = Trace.new();
    const rec = asRecord(raw, fmsg, trc);

    const {version, slug, config, queue, explored, findings} = rec;
    const {pendingReview, pendingDecomposition, status} = rec;
    assert(
      version === 5,
      fmsg("State file from an older version; start a new research", trc),
    );
    assert(isNonEmptyString(slug), fmsg("Invalid slug", trc));
    assert(Array.isArray(queue), fmsg("Invalid queue", trc));
    assert(isStringArray(explored), fmsg("Invalid explored", trc));
    assert(Array.isArray(findings), fmsg("Invalid findings", trc));
    assert(isStatus(status), fmsg("Invalid status", trc));
    assert(
      asRecord(config, fmsg, trc)["breadthFirst"] !== undefined,
      fmsg("Missing config.breadthFirst", trc),
    );

    const o = ResearchState.new();
    o.version = 5;
    o.slug = slug;
    o.config = attemptSync(fmsg("Parse config", trc), () =>
      Config.parse(config),
    );
    o.queue = queue.map((x: unknown, i: number) =>
      attemptSync(fmsg(`Parse queue[${i}]`, trc), () => QueueItem.parse(x)),
    );
    o.explored = new Set(explored);
    o.findings = findings.map((x: unknown, i: number) =>
      attemptSync(fmsg(`Parse findings[${i}]`, trc), () => Finding.parse(x)),
    );
    o.pendingReview = parsePending(pendingReview, fmsg, trc);
    o.pendingDecomposition = parsePendingDecomposition(
      pendingDecomposition,
      fmsg,
      trc,
    );
    assert(
      o.pendingReview === undefined || o.pendingDecomposition === undefined,
      fmsg("Both pendingReview and pendingDecomposition are set", trc),
    );
    o.status = status;
    return o;
  }

  toJSON(): unknown {
    return {
      version: this.version,
      slug: this.slug,
      config: this.config,
      queue: this.queue,
      explored: this.explored === undefined ? undefined : [...this.explored],
      findings: this.findings,
      pendingReview: this.pendingReview ?? null,
      pendingDecomposition: this.pendingDecomposition ?? null,
      status: this.status,
    };
  }
}

function toRootItem(query: string): QueueItem {
  const item = QueueItem.new();
  item.query = query;
  item.parentQuery = "";
  item.parentSummary = "";
  item.rootQuery = query;
  item.decomposed = false;
  item.splitFrom = "";
  return item;
}

function parsePending(
  raw: unknown,
  fmsg: (...m: (string | Trace)[]) => string,
  trc: Trace,
): PendingReview | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  return attemptSync(fmsg("Parse pendingReview", trc), () =>
    PendingReview.parse(raw),
  );
}

function parsePendingDecomposition(
  raw: unknown,
  fmsg: (...m: (string | Trace)[]) => string,
  trc: Trace,
): PendingDecomposition | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  return attemptSync(fmsg("Parse pendingDecomposition", trc), () =>
    PendingDecomposition.parse(raw),
  );
}

function isStatus(v: unknown): v is ResearchStatus {
  return v === "running" || v === "reporting" || v === "done";
}
