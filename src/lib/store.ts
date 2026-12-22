import {mkdir, readFile, rename, writeFile, access} from "node:fs/promises";
import path from "node:path";
import {assert, attempt, Trace, tryCatch} from "unhappy";
import {isNonEmptyString} from "./parse.js";
import {ResearchState} from "../struct/ResearchState.js";

const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_SLUG_BASE = 50;

export function slugify(firstQuery: string, now: Date = new Date()): string {
  const fmsg = (...m: (string | Trace)[]) => `[slugify] ${m.join("; ")}`;
  const base = firstQuery
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_BASE)
    .replace(/-+$/g, "");
  assert(base !== "", fmsg("Query has no usable characters"));
  return `${base}-${now.getTime().toString(36)}`;
}

export function assertValidSlug(slug: string): void {
  const fmsg = (...m: (string | Trace)[]) =>
    `[assertValidSlug] ${m.join("; ")}`;
  const trc = Trace.new();
  trc.push("slug", slug);
  assert(SLUG_PATTERN.test(slug), fmsg("Invalid slug", trc));
}

export function dataDir(baseDir: string, slug: string): string {
  assertValidSlug(slug);
  return path.join(baseDir, slug);
}

export function statePath(baseDir: string, slug: string): string {
  return path.join(dataDir(baseDir, slug), "state.json");
}

export function reviewPath(baseDir: string, slug: string): string {
  return path.join(dataDir(baseDir, slug), "next-queries.conf");
}

export function reportPath(baseDir: string, slug: string): string {
  return path.join(dataDir(baseDir, slug), "report.md");
}

export async function fileExists(file: string): Promise<boolean> {
  const rs = await tryCatch(() => access(file));
  return rs.error === null;
}

export async function writeFileAtomic(
  file: string,
  content: string,
): Promise<void> {
  const fmsg = (...m: (string | Trace)[]) =>
    `[writeFileAtomic] ${m.join("; ")}`;
  const trc = Trace.new();
  trc.push("file", file);
  const tmp = `${file}.tmp`;

  await attempt(fmsg("Create dir", trc), () =>
    mkdir(path.dirname(file), {recursive: true}),
  );
  await attempt(fmsg("Write temp file", trc), () => writeFile(tmp, content));
  await attempt(fmsg("Rename temp file", trc), () => rename(tmp, file));
}

export async function saveState(
  baseDir: string,
  state: ResearchState,
): Promise<void> {
  const fmsg = (...m: (string | Trace)[]) => `[saveState] ${m.join("; ")}`;
  const trc = Trace.new();
  assert(isNonEmptyString(state.slug), fmsg("State has no slug", trc));
  const file = statePath(baseDir, state.slug);
  trc.push("file", file);

  const json = JSON.stringify(state, null, 2);
  await attempt(fmsg("Write state", trc), () => writeFileAtomic(file, json));
}

export async function loadState(
  baseDir: string,
  slug: string,
): Promise<ResearchState> {
  const fmsg = (...m: (string | Trace)[]) => `[loadState] ${m.join("; ")}`;
  const trc = Trace.new();
  const file = statePath(baseDir, slug);
  trc.push("file", file);

  const text = await attempt(fmsg("Read state file", trc), () =>
    readFile(file, "utf8"),
  );
  const raw: unknown = await attempt(fmsg("Parse JSON", trc), async () =>
    JSON.parse(text),
  );
  return attempt(fmsg("Parse state", trc), async () =>
    ResearchState.parse(raw),
  );
}

export async function assertStateAbsent(
  baseDir: string,
  slug: string,
): Promise<void> {
  const fmsg = (...m: (string | Trace)[]) =>
    `[assertStateAbsent] ${m.join("; ")}`;
  const trc = Trace.new();
  const file = statePath(baseDir, slug);
  trc.push("file", file);
  assert(!(await fileExists(file)), fmsg("Research already exists", trc));
}
