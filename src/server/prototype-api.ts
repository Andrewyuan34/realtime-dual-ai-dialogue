import { randomUUID } from "node:crypto";
import {
  parseDialogueSelection,
  type DialogueSessionSelection
} from "../domain/dialogue-settings.js";
import { parseVoiceSelection } from "../domain/voice-settings.js";

export interface LiveSession {
  nextBatch(): Promise<unknown>;
  close(): Promise<void>;
}

export interface PrototypeApiOptions {
  configuration: {
    ttsConfigured: boolean;
    dialogueConfigured: boolean;
  };
  createSession: (selection: DialogueSessionSelection) => Promise<LiveSession>;
  idFactory?: () => string;
}

export interface ApiResponse {
  status: number;
  body: unknown;
}

export class PrototypeApi {
  private readonly sessions = new Map<string, LiveSession>();

  constructor(private readonly options: PrototypeApiOptions) {}

  async handle(method: string, path: string, body: unknown): Promise<ApiResponse> {
    if (method === "GET" && path === "/api/health") {
      const { ttsConfigured, dialogueConfigured } = this.options.configuration;
      return {
        status: 200,
        body: {
          ok: true,
          provider: "doubao",
          configured: ttsConfigured && dialogueConfigured,
          services: {
            tts: ttsConfigured,
            realtimeDialogue: dialogueConfigured
          }
        }
      };
    }

    if (method === "POST" && path === "/api/session/start") {
      if (!this.options.configuration.ttsConfigured) {
        return { status: 503, body: { error: "DOUBAO_API_KEY_NOT_CONFIGURED" } };
      }
      if (!this.options.configuration.dialogueConfigured) {
        return { status: 503, body: { error: "ARK_API_KEY_NOT_CONFIGURED" } };
      }
      const selection = parseDialogueSelection(body);
      if (selection === undefined) {
        return { status: 400, body: { error: "INVALID_DIALOGUE_SELECTION" } };
      }
      const voices = parseVoiceSelection(body);
      if (voices === undefined) {
        return { status: 400, body: { error: "INVALID_VOICE_SELECTION" } };
      }
      const session = await this.options.createSession({ ...selection, ...voices });
      const sessionId = (this.options.idFactory ?? randomUUID)();
      this.sessions.set(sessionId, session);
      try {
        const batch = await session.nextBatch();
        return { status: 201, body: { sessionId, batch } };
      } catch (error) {
        this.sessions.delete(sessionId);
        try {
          await session.close();
        } catch {
          // Preserve the causal provider failure; cleanup is best-effort here.
        }
        throw error;
      }
    }

    if (method === "POST" && path === "/api/session/next") {
      const sessionId = readSessionId(body);
      if (sessionId === undefined) return invalidSessionId();
      const session = this.sessions.get(sessionId);
      if (session === undefined) return missingSession();
      return { status: 200, body: { batch: await session.nextBatch() } };
    }

    if (method === "POST" && path === "/api/session/stop") {
      const sessionId = readSessionId(body);
      if (sessionId === undefined) return invalidSessionId();
      const session = this.sessions.get(sessionId);
      if (session === undefined) return missingSession();
      this.sessions.delete(sessionId);
      await session.close();
      return { status: 200, body: { stopped: true } };
    }

    return { status: 404, body: { error: "NOT_FOUND" } };
  }
}

function readSessionId(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null || !("sessionId" in body)) return undefined;
  return typeof body.sessionId === "string" && body.sessionId.length > 0
    ? body.sessionId
    : undefined;
}

function invalidSessionId(): ApiResponse {
  return { status: 400, body: { error: "INVALID_SESSION_ID" } };
}

function missingSession(): ApiResponse {
  return { status: 404, body: { error: "SESSION_NOT_FOUND" } };
}
