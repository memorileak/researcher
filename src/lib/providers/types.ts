import type {FetchFn} from "../../struct/Shared.js";

export type ChatMessage = {role: "system" | "user"; content: string};

export class ChatRequest {
  messages: ChatMessage[];
  model: string;
  baseUrl: string;
  headers: Record<string, string>;
  /** 0 means unset: the protocol default applies. */
  maxOutputTokens: number;

  constructor() {
    this.messages = [];
    this.model = "";
    this.baseUrl = "";
    this.headers = {};
    this.maxOutputTokens = 0;
  }

  static new(): ChatRequest {
    return new ChatRequest();
  }
}

export type Protocol = (req: ChatRequest, fetchFn: FetchFn) => Promise<string>;
