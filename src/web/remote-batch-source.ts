import type { TimelinePlan } from "../audio/timeline-planner.js";
import {
  DEFAULT_DIALOGUE_SELECTION,
  type DialogueSessionSelection
} from "../domain/dialogue-settings.js";
import { DEFAULT_VOICE_SELECTION } from "../domain/voice-settings.js";
import type { PlaybackBatch, PlaybackBatchSource } from "./rolling-playback-coordinator.js";

export type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

interface WireBatch {
  batchId: string;
  plan: TimelinePlan;
  audio: Record<string, string>;
}

export class RemoteBatchSource implements PlaybackBatchSource {
  private sessionId: string | undefined;
  private stopped = false;

  private readonly fetcher: FetchLike;
  private readonly selection: DialogueSessionSelection;

  constructor(
    options: { fetcher?: FetchLike; selection?: Partial<DialogueSessionSelection> } = {}
  ) {
    this.fetcher = options.fetcher ?? ((input, init) => fetch(input, init));
    this.selection = {
      ...DEFAULT_DIALOGUE_SELECTION,
      ...DEFAULT_VOICE_SELECTION,
      ...options.selection
    };
  }

  async next(): Promise<PlaybackBatch | null> {
    if (this.stopped) return null;
    if (this.sessionId === undefined) {
      const payload = await this.request("/api/session/start", this.selection);
      if (!isObject(payload) || typeof payload.sessionId !== "string") {
        throw new Error("INVALID_START_RESPONSE");
      }
      this.sessionId = payload.sessionId;
      return decodeBatch(payload.batch);
    }
    const payload = await this.request("/api/session/next", {
      sessionId: this.sessionId
    });
    if (!isObject(payload)) throw new Error("INVALID_NEXT_RESPONSE");
    return decodeBatch(payload.batch);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.sessionId === undefined) return;
    await this.request("/api/session/stop", { sessionId: this.sessionId });
  }

  private async request(path: string, body: unknown): Promise<unknown> {
    const response = await this.fetcher(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const payload: unknown = await response.json();
    if (!response.ok) {
      const code = isObject(payload) && typeof payload.error === "string"
        ? payload.error
        : `HTTP_${response.status}`;
      const detail = isObject(payload) && typeof payload.message === "string"
        ? payload.message
        : undefined;
      throw new Error(detail === undefined ? code : `${code}:${detail}`);
    }
    return payload;
  }
}

function decodeBatch(value: unknown): PlaybackBatch {
  if (
    !isObject(value) ||
    typeof value.batchId !== "string" ||
    !isObject(value.plan) ||
    !isObject(value.audio)
  ) {
    throw new Error("INVALID_BATCH_RESPONSE");
  }
  const pcmByEventId = new Map<string, Uint8Array>();
  for (const [eventId, encoded] of Object.entries(value.audio)) {
    if (typeof encoded !== "string") throw new Error(`INVALID_AUDIO:${eventId}`);
    pcmByEventId.set(eventId, decodeBase64(encoded));
  }
  return {
    batchId: value.batchId,
    plan: value.plan as unknown as TimelinePlan,
    pcmByEventId
  };
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
