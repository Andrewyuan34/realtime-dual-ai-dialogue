import type {
  ChatMessage,
  DialogueCompletionClient
} from "../../server/dynamic-dialogue-generator.js";

export type ArkFetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

export interface ArkDialogueClientOptions {
  apiKey: string;
  model: string;
  fetcher?: ArkFetchLike;
  endpoint?: string;
}

export class ArkDialogueClient implements DialogueCompletionClient {
  private readonly fetcher: ArkFetchLike;
  private readonly endpoint: string;

  constructor(private readonly options: ArkDialogueClientOptions) {
    this.fetcher = options.fetcher ?? ((input, init) => fetch(input, init));
    this.endpoint =
      options.endpoint ?? "https://ark.cn-beijing.volces.com/api/v3/chat/completions";
  }

  async complete(messages: ChatMessage[]): Promise<string> {
    const response = await this.fetcher(this.endpoint, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + this.options.apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: this.options.model,
        messages,
        stream: false,
        thinking: { type: "disabled" },
        temperature: 0.9,
        max_tokens: 2_500
      })
    });

    const payload: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      throw new Error("ARK_HTTP_" + response.status + ":" + readErrorCode(payload));
    }

    const content = readAssistantContent(payload);
    if (content === undefined) throw new Error("ARK_INVALID_RESPONSE");
    return content;
  }

  async *stream(messages: ChatMessage[]): AsyncGenerator<string> {
    const response = await this.fetcher(this.endpoint, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + this.options.apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: this.options.model,
        messages,
        stream: true,
        thinking: { type: "disabled" },
        temperature: 0.9,
        max_tokens: 2_500
      })
    });

    if (!response.ok) {
      const payload: unknown = await response.json().catch(() => undefined);
      throw new Error("ARK_HTTP_" + response.status + ":" + readErrorCode(payload));
    }
    if (response.body === null) throw new Error("ARK_STREAM_BODY_MISSING");

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const next = await reader.read();
      buffer += decoder.decode(next.value, { stream: !next.done });
      let newlineIndex = buffer.indexOf("\n");
      while (newlineIndex >= 0) {
        const line = buffer.slice(0, newlineIndex).trim();
        buffer = buffer.slice(newlineIndex + 1);
        if (line.startsWith("data:")) {
          const data = line.slice(5).trim();
          if (data === "[DONE]") return;
          const delta = readStreamDelta(data);
          if (delta !== undefined) yield delta;
        }
        newlineIndex = buffer.indexOf("\n");
      }
      if (next.done) break;
    }
  }
}

function readAssistantContent(payload: unknown): string | undefined {
  if (!isObject(payload) || !Array.isArray(payload.choices)) return undefined;
  const first = payload.choices[0];
  if (!isObject(first) || !isObject(first.message)) return undefined;
  const content = first.message.content;
  return typeof content === "string" && content.trim().length > 0
    ? content
    : undefined;
}

function readErrorCode(payload: unknown): string {
  if (!isObject(payload) || !isObject(payload.error)) return "UNKNOWN";
  const code = payload.error.code;
  return typeof code === "string" && code.length > 0 ? code : "UNKNOWN";
}

function readStreamDelta(data: string): string | undefined {
  let payload: unknown;
  try {
    payload = JSON.parse(data);
  } catch {
    throw new Error("ARK_INVALID_STREAM_EVENT");
  }
  if (!isObject(payload) || !Array.isArray(payload.choices)) return undefined;
  const first = payload.choices[0];
  if (!isObject(first) || !isObject(first.delta)) return undefined;
  return typeof first.delta.content === "string"
    ? first.delta.content
    : undefined;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
