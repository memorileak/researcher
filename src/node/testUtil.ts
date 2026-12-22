import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {Config} from "../struct/Config.js";
import {Env} from "../struct/Env.js";
import {ResearchState} from "../struct/ResearchState.js";
import {Shared} from "../struct/Shared.js";
import type {AskFn, FetchFn} from "../struct/Shared.js";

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

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {status: 200});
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

export function startState(slug: string, queries: string[]): ResearchState {
  return ResearchState.start(slug, queries, Config.defaults());
}
