import type {FetchFn} from "../../struct/Shared.js";

export type ChatMessage = {role: "system" | "user"; content: string};

export class ChatRequest {
  messages: ChatMessage[] | undefined;
  model: string | undefined;
  baseUrl: string | undefined;
  headers: Record<string, string> | undefined;
  maxOutputTokens: number | undefined;

  static new(): ChatRequest {
    const o = new ChatRequest();
    o.messages = undefined;
    o.model = undefined;
    o.baseUrl = undefined;
    o.headers = undefined;
    o.maxOutputTokens = undefined;
    return o;
  }
}

export type Protocol = (req: ChatRequest, fetchFn: FetchFn) => Promise<string>;
