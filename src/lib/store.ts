import {mkdir, readFile, rename, writeFile, access} from "node:fs/promises";
import path from "node:path";
import {assert, attempt, tracer, tryCatch} from "unhappy";
import {isNonEmptyString} from "./parse.js";
import {ResearchState} from "../struct/ResearchState.js";
import {parseWith} from "./zod-parse.js";

const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_SLUG_BASE = 50;

export function slugify(firstQuery: string, now: Date = new Date()): string {
  const {at} = tracer("slugify", {firstQuery});
  const base = firstQuery
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_BASE)
    .replace(/-+$/g, "");
  assert(at("Check base"), base !== "", "Query has no usable characters");
  return `${base}-${now.getTime().toString(36)}`;
}

export function assertValidSlug(slug: string): void {
  const {at} = tracer("assertValidSlug", {slug});
  assert(at("Check slug"), SLUG_PATTERN.test(slug), "Invalid slug");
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
  const {at} = tracer("writeFileAtomic", {file});
  const tmp = `${file}.tmp`;

  await attempt(at("Create dir"), () =>
    mkdir(path.dirname(file), {recursive: true}),
  );
  await attempt(at("Write temp file"), () => writeFile(tmp, content));
  await attempt(at("Rename temp file"), () => rename(tmp, file));
}

export async function saveState(
  baseDir: string,
  state: ResearchState,
): Promise<void> {
  const {at, note} = tracer("saveState", {baseDir});
  assert(at("Check slug"), isNonEmptyString(state.slug), "State has no slug");
  note({slug: state.slug});
  const file = statePath(baseDir, state.slug);
  note({file});

  const json = JSON.stringify(state, null, 2);
  await attempt(at("Write state"), () => writeFileAtomic(file, json));
}

export async function loadState(
  baseDir: string,
  slug: string,
): Promise<ResearchState> {
  const {at, note} = tracer("loadState", {baseDir, slug});
  const file = statePath(baseDir, slug);
  note({file});

  const text = await attempt(at("Read state file"), () =>
    readFile(file, "utf8"),
  );
  const raw: unknown = await attempt(at("Parse JSON"), async () =>
    JSON.parse(text),
  );
  return parseWith(at("Parse state"), ResearchState, raw);
}

export async function assertStateAbsent(
  baseDir: string,
  slug: string,
): Promise<void> {
  const {at, note} = tracer("assertStateAbsent", {baseDir, slug});
  const file = statePath(baseDir, slug);
  note({file});
  assert(
    at("Check state absent"),
    !(await fileExists(file)),
    "Research already exists",
  );
}
