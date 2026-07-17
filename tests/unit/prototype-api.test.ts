import { describe, expect, it, vi } from "vitest";
import {
  PrototypeApi,
  type LiveSession,
  type PrototypeApiOptions
} from "../../src/server/prototype-api.js";

describe("PrototypeApi", () => {
  it("reports configuration without exposing the credential", async () => {
    const api = new PrototypeApi({
      configuration: { ttsConfigured: true, dialogueConfigured: false },
      createSession: vi.fn()
    });
    const response = await api.handle("GET", "/api/health", undefined);
    expect(response).toEqual({
      status: 200,
      body: {
        ok: true,
        provider: "doubao",
        configured: false,
        services: { tts: true, realtimeDialogue: false }
      }
    });
    expect(JSON.stringify(response)).not.toContain("apiKey");
  });

  it("identifies whether the missing credential is realtime dialogue or TTS", async () => {
    const missingArk = new PrototypeApi({
      configuration: { ttsConfigured: true, dialogueConfigured: false },
      createSession: vi.fn()
    });
    await expect(missingArk.handle("POST", "/api/session/start", {})).resolves.toEqual({
      status: 503,
      body: { error: "ARK_API_KEY_NOT_CONFIGURED" }
    });

    const missingTts = new PrototypeApi({
      configuration: { ttsConfigured: false, dialogueConfigured: true },
      createSession: vi.fn()
    });
    await expect(missingTts.handle("POST", "/api/session/start", {})).resolves.toEqual({
      status: 503,
      body: { error: "DOUBAO_API_KEY_NOT_CONFIGURED" }
    });
  });

  it("creates a session, returns sequential batches, and closes it", async () => {
    const session = new FakeSession();
    const createSession = vi.fn(async () => session);
    const api = configuredApi(createSession);

    const started = await api.handle("POST", "/api/session/start", {
      mode: "sarcasm",
      intensity: "unfiltered",
      voiceA: "vivi",
      voiceB: "dayi"
    });
    expect(started.status).toBe(201);
    const sessionId = (started.body as { sessionId: string }).sessionId;
    expect(started.body).toMatchObject({ sessionId, batch: { batchId: "b1" } });
    expect(createSession).toHaveBeenCalledWith({
      mode: "sarcasm",
      intensity: "unfiltered",
      voiceA: "vivi",
      voiceB: "dayi"
    });

    const next = await api.handle("POST", "/api/session/next", { sessionId });
    expect(next.body).toMatchObject({ batch: { batchId: "b2" } });
    const stopped = await api.handle("POST", "/api/session/stop", { sessionId });
    expect(stopped).toEqual({ status: 200, body: { stopped: true } });
    expect(session.closed).toBe(true);

    const afterStop = await api.handle("POST", "/api/session/next", { sessionId });
    expect(afterStop.status).toBe(404);
  });

  it("rejects an unknown relationship state before creating a paid session", async () => {
    const createSession = vi.fn();
    const api = configuredApi(createSession);

    const response = await api.handle("POST", "/api/session/start", {
      mode: "unknown",
      intensity: "clear"
    });

    expect(response).toEqual({ status: 400, body: { error: "INVALID_DIALOGUE_SELECTION" } });
    expect(createSession).not.toHaveBeenCalled();
  });

  it("rejects an unknown or duplicated voice before creating a paid session", async () => {
    const createSession = vi.fn();
    const api = configuredApi(createSession);

    await expect(
      api.handle("POST", "/api/session/start", { voiceA: "unknown", voiceB: "dayi" })
    ).resolves.toEqual({ status: 400, body: { error: "INVALID_VOICE_SELECTION" } });
    await expect(
      api.handle("POST", "/api/session/start", { voiceA: "vivi", voiceB: "vivi" })
    ).resolves.toEqual({ status: 400, body: { error: "INVALID_VOICE_SELECTION" } });
    expect(createSession).not.toHaveBeenCalled();
  });

  it("rejects malformed and unknown requests", async () => {
    const api = configuredApi(vi.fn());
    await expect(api.handle("POST", "/api/session/next", {})).resolves.toMatchObject({ status: 400 });
    await expect(
      api.handle("POST", "/api/session/next", { sessionId: "missing" })
    ).resolves.toMatchObject({ status: 404 });
    await expect(api.handle("GET", "/not-found", undefined)).resolves.toMatchObject({ status: 404 });
  });

  it("cleans up a newly created session when its first batch fails", async () => {
    const session: LiveSession & { close: ReturnType<typeof vi.fn> } = {
      nextBatch: async () => {
        throw new Error("first batch failed");
      },
      close: vi.fn(async () => undefined)
    };
    const api = new PrototypeApi({
      configuration: { ttsConfigured: true, dialogueConfigured: true },
      idFactory: () => "failed-session",
      createSession: async () => session
    });

    await expect(api.handle("POST", "/api/session/start", {})).rejects.toThrow(
      "first batch failed"
    );
    expect(session.close).toHaveBeenCalledTimes(1);
    await expect(
      api.handle("POST", "/api/session/next", { sessionId: "failed-session" })
    ).resolves.toMatchObject({ status: 404 });
  });

  it("preserves the first-batch error even if cleanup also fails", async () => {
    const api = new PrototypeApi({
      configuration: { ttsConfigured: true, dialogueConfigured: true },
      createSession: async () => ({
        nextBatch: async () => {
          throw new Error("ORIGINAL_PROVIDER_ERROR");
        },
        close: async () => {
          throw new Error("SECONDARY_CLEANUP_ERROR");
        }
      })
    });

    await expect(api.handle("POST", "/api/session/start", {})).rejects.toThrow(
      "ORIGINAL_PROVIDER_ERROR"
    );
  });

  it("rejects empty and non-string session ids on next and stop", async () => {
    const api = configuredApi(vi.fn());
    for (const body of [null, { sessionId: "" }, { sessionId: 42 }]) {
      await expect(api.handle("POST", "/api/session/next", body)).resolves.toMatchObject({
        status: 400
      });
    }
    await expect(
      api.handle("POST", "/api/session/stop", { sessionId: "missing" })
    ).resolves.toMatchObject({ status: 404 });
  });
});

class FakeSession implements LiveSession {
  private index = 0;
  closed = false;
  async nextBatch() {
    this.index += 1;
    return { batchId: `b${this.index}`, plan: { items: [], totalDurationMs: 10_000 }, audio: {} };
  }
  async close(): Promise<void> {
    this.closed = true;
  }
}

function configuredApi(createSession: PrototypeApiOptions["createSession"]): PrototypeApi {
  return new PrototypeApi({
    configuration: { ttsConfigured: true, dialogueConfigured: true },
    createSession
  });
}
