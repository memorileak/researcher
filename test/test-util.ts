import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {errmsg} from "unhappy";
import {z} from "zod";
import {Config} from "../src/struct/Config.js";
import type {ChatMessage} from "../src/lib/llm.js";
import type {ReportItem} from "../src/lib/prompt.js";
import {Env} from "../src/struct/Env.js";
import {Finding} from "../src/struct/Finding.js";
import {
  startState as startStateWith,
  type ResearchState,
} from "../src/struct/ResearchState.js";
import {Shared} from "../src/struct/Shared.js";
import type {AskFn, FetchFn} from "../src/struct/Shared.js";

/** Validator for assert.throws: a ZodError with an issue at the given path. */
export function zodIssueAt(path: string): (err: unknown) => boolean {
  return (err) =>
    err instanceof z.ZodError &&
    err.issues.some((i) => i.path.join(".") === path);
}

/** Validator for assert.rejects: matches against the message and its traces. */
export function errmsgMatches(re: RegExp): (err: unknown) => boolean {
  return (err) => re.test(errmsg(err));
}

export async function withTmp(fn: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(path.join(tmpdir(), "researcher-"));
  try {
    await fn(dir);
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
}

export function testEnv(contextTokens = 100000): Env {
  return Env.parse({
    BRAVE_API_KEY: "b",
    LLM_API_KEY: "l",
    LLM_MODEL: "m",
    LLM_CONTEXT_TOKENS: String(contextTokens),
    LLM_BASE_URL: "http://llm/v1",
  });
}

export type Stub = {
  fetchFn: FetchFn;
  braveQueries: string[];
  llmPrompts: string[];
  decomposePrompts: string[];
};

export const ATOMIC_REPLY = '{"atomic":true,"subQueries":[]}';

function isDecomposePrompt(prompt: string): boolean {
  return prompt.includes('{"atomic": boolean, "subQueries": string[]}');
}

export function stubFetch(
  llmReply: (prompt: string) => string,
  decomposeReply: (prompt: string) => string = () => ATOMIC_REPLY,
): Stub {
  const braveQueries: string[] = [];
  const llmPrompts: string[] = [];
  const decomposePrompts: string[] = [];
  const fetchFn: FetchFn = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === "api.search.brave.com") {
      const q = url.searchParams.get("q") ?? "";
      braveQueries.push(q);
      return json({
        grounding: {
          generic: [
            {
              title: `T ${q}`,
              url: `https://x/${encodeURIComponent(q)}`,
              snippets: [`snippet for ${q}`],
            },
          ],
        },
      });
    }
    const body: unknown = JSON.parse(String(init?.body));
    const prompt = readPrompt(body);
    const reply = isDecomposePrompt(prompt)
      ? (decomposePrompts.push(prompt), decomposeReply(prompt))
      : (llmPrompts.push(prompt), llmReply(prompt));
    return json({choices: [{message: {content: reply}}]});
  };
  return {fetchFn, braveQueries, llmPrompts, decomposePrompts};
}

function readPrompt(body: unknown): string {
  if (typeof body !== "object" || body === null) {
    return "";
  }
  const messages: unknown = "messages" in body ? body.messages : undefined;
  if (!Array.isArray(messages)) {
    return "";
  }
  const first: unknown = messages[0];
  if (typeof first !== "object" || first === null) {
    return "";
  }
  const content: unknown = "content" in first ? first.content : undefined;
  return typeof content === "string" ? content : "";
}

export function summaryReply(
  summary: string,
  recommended: string[],
  background = "",
): string {
  return JSON.stringify({summary, background, recommendedQueries: recommended});
}

export function makeShared(
  baseDir: string,
  opts: {
    state?: ResearchState;
    fetchFn?: FetchFn;
    ask?: AskFn;
    contextTokens?: number;
  } = {},
): Shared {
  const shared = Shared.new();
  shared.baseDir = baseDir;
  shared.env = testEnv(opts.contextTokens);
  if (opts.state !== undefined) {
    shared.state = opts.state;
  }
  shared.fetchFn = opts.fetchFn;
  shared.ask = opts.ask;
  return shared;
}

export function startState(
  slug: string,
  queries: string[],
  config: Config = Config.parse({}),
): ResearchState {
  return startStateWith(slug, queries, config);
}

export const env = Env.parse({
  BRAVE_API_KEY: "brave-secret",
  LLM_API_KEY: "llm-secret",
  LLM_MODEL: "m",
  LLM_CONTEXT_TOKENS: "8000",
  LLM_BASE_URL: "http://llm/v1",
});

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {status});
}

export function words(n: number): string {
  return Array.from({length: n}, () => "w").join(" ");
}

export function note(text: string, root = "r"): ReportItem {
  return {root, text};
}

export function fakeChat(reply: (prompt: string) => string) {
  const prompts: string[] = [];
  const chat = async (messages: ChatMessage[]) => {
    const prompt = messages[0]?.content ?? "";
    prompts.push(prompt);
    return reply(prompt);
  };
  return {chat, prompts};
}

export function finding(query: string, urls: [string, string][]): Finding {
  return Finding.parse({
    query,
    parentQuery: "",
    rootQuery: query,
    summary: "s",
    background: "",
    results: urls.map(([title, url]) => ({title, url, snippets: []})),
    recommendedQueries: [],
  });
}

export function twoRoots(): ReportItem[] {
  return [
    note("### a1\nA one", "QA"),
    note("### b1\nB one", "QB"),
    note("### a2\nA two", "QA"),
  ];
}
