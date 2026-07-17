import { describe, expect, it } from "vitest";
import { decodeServerFrame } from "../../src/providers/doubao/codec.js";
import {
  DoubaoTtsConnection,
  type BinaryTransport
} from "../../src/providers/doubao/tts-connection.js";

describe("DoubaoTtsConnection", () => {
  it("opens the protocol connection before accepting synthesis work", async () => {
    const transport = new FakeTransport();
    const actor = createActor(transport);

    actor.connect();
    expect(decodeServerFrame(transport.sent[0]!)).toEqual(
      expect.objectContaining({ eventId: 1, payload: {} })
    );

    await expect(
      actor.synthesize({
        eventId: "line-1",
        text: "你好。",
        contextTexts: ["平静地说。"],
        speechRate: 0,
        loudnessRate: 0
      })
    ).rejects.toThrow(/TTS_CONNECTION_NOT_READY/);
  });

  it("streams text only after SessionStarted and resolves assembled PCM on SessionFinished", async () => {
    const transport = new FakeTransport();
    const actor = createActor(transport);
    const ready: Promise<void> = actor.connect();
    transport.receive(serverFrame({ eventId: 50, payload: {}, serialization: 1 }));
    await expect(ready).resolves.toBeUndefined();

    const resultPromise = actor.synthesize({
      eventId: "line-1",
      text: "今天是星期二。",
      contextTexts: ["带着一点克制的怀疑说。"],
      speechRate: -8,
      loudnessRate: -5
    });

    const startSession = decodeServerFrame(transport.sent[1]!);
    expect(startSession).toEqual(
      expect.objectContaining({
        eventId: 100,
        sessionId: "session-fixed",
        payload: expect.objectContaining({
          event: 100,
          req_params: expect.objectContaining({
            speaker: "zh_female_gaolengyujie_uranus_bigtts",
            context_texts: ["带着一点克制的怀疑说。"],
            speech_rate: -8,
            loudness_rate: -5,
            audio_params: { format: "pcm", sample_rate: 24000 }
          })
        })
      })
    );
    expect(transport.sent).toHaveLength(2);

    transport.receive(
      serverFrame({ eventId: 150, sessionId: "session-fixed", payload: {}, serialization: 1 })
    );

    const afterStarted = transport.sent.slice(2).map((frame) => decodeServerFrame(frame));
    expect(afterStarted.map((frame) => frame.eventId)).toEqual([200, 200, 102]);
    expect(afterStarted.slice(0, 2).map((frame) => (frame.payload as any).req_params.text)).toEqual([
      "今天是星",
      "期二。"
    ]);

    transport.receive(
      serverFrame({
        eventId: 352,
        sessionId: "session-fixed",
        payload: new Uint8Array([1, 2]),
        serialization: 0,
        messageType: 11
      })
    );
    transport.receive(
      serverFrame({
        eventId: 352,
        sessionId: "session-fixed",
        payload: new Uint8Array([3, 4]),
        serialization: 0,
        messageType: 11
      })
    );
    transport.receive(
      serverFrame({
        eventId: 152,
        sessionId: "session-fixed",
        payload: { usage: { text_words: 8 } },
        serialization: 1
      })
    );

    await expect(resultPromise).resolves.toEqual({
      eventId: "line-1",
      sessionId: "session-fixed",
      pcm: new Uint8Array([1, 2, 3, 4]),
      usage: { text_words: 8 }
    });
  });

  it("rejects concurrent work on one actor connection", async () => {
    const transport = new FakeTransport();
    const actor = createActor(transport);
    const ready = actor.connect();
    transport.receive(serverFrame({ eventId: 50, payload: {}, serialization: 1 }));
    await ready;
    void actor.synthesize({
      eventId: "line-1",
      text: "第一句。",
      contextTexts: [],
      speechRate: 0,
      loudnessRate: 0
    });

    await expect(
      actor.synthesize({
        eventId: "line-2",
        text: "第二句。",
        contextTexts: [],
        speechRate: 0,
        loudnessRate: 0
      })
    ).rejects.toThrow(/TTS_SESSION_BUSY/);
  });

  it("ignores unrelated frames, includes section context, and tolerates missing usage", async () => {
    const transport = new FakeTransport();
    const actor = new DoubaoTtsConnection({
      transport,
      speaker: "voice-b",
      idFactory: () => "session-fixed"
    });
    const firstConnect = actor.connect();
    const secondConnect = actor.connect();
    expect(secondConnect).toBe(firstConnect);
    expect(transport.sent).toHaveLength(1);

    transport.receive(serverFrame({ eventId: 99, payload: {}, serialization: 1 }));
    transport.receive(serverFrame({ eventId: 50, payload: {}, serialization: 1 }));
    await firstConnect;
    const promise = actor.synthesize({
      eventId: "line-with-section",
      text: "短句。",
      contextTexts: [],
      speechRate: 0,
      loudnessRate: 0,
      sectionId: "scene-1"
    });
    expect((decodeServerFrame(transport.sent[1]!).payload as any).req_params.section_id).toBe(
      "scene-1"
    );

    transport.receive(
      serverFrame({ eventId: 150, sessionId: "another-session", payload: {}, serialization: 1 })
    );
    expect(transport.sent).toHaveLength(2);
    transport.receive(
      serverFrame({ eventId: 150, sessionId: "session-fixed", payload: {}, serialization: 1 })
    );
    transport.receive(
      serverFrame({
        eventId: 352,
        sessionId: "session-fixed",
        payload: { not: "audio" },
        serialization: 1
      })
    );
    transport.receive(
      serverFrame({
        eventId: 152,
        sessionId: "session-fixed",
        payload: { usage: { text_words: "unknown" } },
        serialization: 1
      })
    );

    await expect(promise).resolves.toEqual({
      eventId: "line-with-section",
      sessionId: "session-fixed",
      pcm: new Uint8Array()
    });
  });

  it("finishes the protocol connection cleanly", async () => {
    const transport = new FakeTransport();
    const actor = createActor(transport);
    const ready = actor.connect();
    transport.receive(serverFrame({ eventId: 50, payload: {}, serialization: 1 }));
    await ready;

    const disconnected: Promise<void> = actor.disconnect();
    expect(decodeServerFrame(transport.sent.at(-1)!)).toEqual(
      expect.objectContaining({ eventId: 2, payload: {} })
    );
    transport.receive(serverFrame({ eventId: 52, payload: {}, serialization: 1 }));
    await expect(disconnected).resolves.toBeUndefined();
  });

  it("rejects a pending connection when the transport reports an error", async () => {
    const transport = new FakeTransport();
    const actor = createActor(transport);

    const connected = actor.connect();
    transport.fail(new Error("401 Unauthorized"));

    await expect(connected).rejects.toThrow("401 Unauthorized");
    await expect(
      actor.synthesize({
        eventId: "later",
        text: "稍后。",
        contextTexts: ["平静地说。"],
        speechRate: 0,
        loudnessRate: 0
      })
    ).rejects.toThrow("TTS_CONNECTION_NOT_READY");
  });

  it("rejects ConnectionFailed protocol events with the server detail", async () => {
    const transport = new FakeTransport();
    const actor = createActor(transport);

    const connected = actor.connect();
    transport.receive(
      serverFrame({
        eventId: 51,
        payload: { error: "invalid api key" },
        serialization: 1
      })
    );

    await expect(connected).rejects.toThrow(/invalid api key/);
  });

  it("uses a stable error code when ConnectionFailed has no detail", async () => {
    const transport = new FakeTransport();
    const actor = createActor(transport);
    const connected = actor.connect();

    transport.receive(
      serverFrame({ eventId: 51, payload: {}, serialization: 1 })
    );

    await expect(connected).rejects.toThrow("DOUBAO_CONNECTION_FAILED");
  });

  it("rejects SessionFailed protocol events and releases the actor", async () => {
    const transport = new FakeTransport();
    const actor = createActor(transport);
    const ready = actor.connect();
    transport.receive(serverFrame({ eventId: 50, payload: {}, serialization: 1 }));
    await ready;
    const result = actor.synthesize({
      eventId: "line-failed",
      text: "这句会失败。",
      contextTexts: ["平静地说。"],
      speechRate: 0,
      loudnessRate: 0
    });

    transport.receive(
      serverFrame({
        eventId: 153,
        sessionId: "session-fixed",
        payload: { message: "speaker unavailable" },
        serialization: 1
      })
    );

    await expect(result).rejects.toThrow(/speaker unavailable/);
  });

  it("treats event 151 as SessionCanceled instead of misreporting it as SessionFailed", async () => {
    const transport = new FakeTransport();
    const actor = createActor(transport);
    const ready = actor.connect();
    transport.receive(serverFrame({ eventId: 50, payload: {}, serialization: 1 }));
    await ready;
    const result = actor.synthesize({
      eventId: "line-canceled",
      text: "这句被取消。",
      contextTexts: [],
      speechRate: 0,
      loudnessRate: 0
    });

    transport.receive(
      serverFrame({
        eventId: 151,
        sessionId: "session-fixed",
        payload: { reason: "request canceled" },
        serialization: 1
      })
    );

    await expect(result).rejects.toThrow(/DOUBAO_SESSION_CANCELED.*request canceled/);
  });

  it("rejects active synthesis when the socket fails", async () => {
    const transport = new FakeTransport();
    const actor = createActor(transport);
    const ready = actor.connect();
    transport.receive(serverFrame({ eventId: 50, payload: {}, serialization: 1 }));
    await ready;
    const result = actor.synthesize({
      eventId: "socket-failed",
      text: "还没说完。",
      contextTexts: [],
      speechRate: 0,
      loudnessRate: 0
    });

    transport.fail(new Error("socket reset"));

    await expect(result).rejects.toThrow("socket reset");
  });

  it("rejects a pending disconnect when the socket fails", async () => {
    const transport = new FakeTransport();
    const actor = createActor(transport);
    const ready = actor.connect();
    transport.receive(serverFrame({ eventId: 50, payload: {}, serialization: 1 }));
    await ready;
    const disconnected = actor.disconnect();

    transport.fail(new Error("closed early"));

    await expect(disconnected).rejects.toThrow("closed early");
  });

  it("turns a protocol error frame into a rejected connection instead of throwing", async () => {
    const transport = new FakeTransport();
    const actor = createActor(transport);
    const connected = actor.connect();

    expect(() =>
      transport.receive(serverErrorFrame(429, { message: "too many concurrent sessions" }))
    ).not.toThrow();
    await expect(connected).rejects.toThrow(/too many concurrent sessions/);
  });
});

function createActor(transport: FakeTransport): DoubaoTtsConnection {
  return new DoubaoTtsConnection({
    transport,
    speaker: "zh_female_gaolengyujie_uranus_bigtts",
    idFactory: () => "session-fixed",
    textChunkCharacters: 4
  });
}

class FakeTransport implements BinaryTransport {
  sent: Uint8Array[] = [];
  private handler: ((frame: Uint8Array) => void) | undefined;
  private errorHandler: ((error: Error) => void) | undefined;

  send(frame: Uint8Array): void {
    this.sent.push(frame);
  }

  onMessage(handler: (frame: Uint8Array) => void): void {
    this.handler = handler;
  }

  onError(handler: (error: Error) => void): void {
    this.errorHandler = handler;
  }

  receive(frame: Uint8Array): void {
    this.handler?.(frame);
  }

  fail(error: Error): void {
    this.errorHandler?.(error);
  }
}

function serverFrame(options: {
  eventId: number;
  connectionId?: string;
  sessionId?: string;
  payload: object | Uint8Array;
  serialization: 0 | 1;
  messageType?: number;
}): Uint8Array {
  const encoder = new TextEncoder();
  const connection =
    options.eventId >= 50 && options.eventId <= 52
      ? encoder.encode(options.connectionId ?? "connect-fixed")
      : undefined;
  const session = options.sessionId === undefined ? undefined : encoder.encode(options.sessionId);
  const payload =
    options.payload instanceof Uint8Array
      ? options.payload
      : encoder.encode(JSON.stringify(options.payload));
  const length =
    8 +
    (connection === undefined ? 0 : 4 + connection.length) +
    (session === undefined ? 0 : 4 + session.length) +
    4 +
    payload.length;
  const frame = new Uint8Array(length);
  const view = new DataView(frame.buffer);
  frame.set([0x11, ((options.messageType ?? 9) << 4) | 0x04, options.serialization << 4, 0]);
  let offset = 4;
  view.setUint32(offset, options.eventId);
  offset += 4;
  if (connection !== undefined) {
    view.setUint32(offset, connection.length);
    offset += 4;
    frame.set(connection, offset);
    offset += connection.length;
  }
  if (session !== undefined) {
    view.setUint32(offset, session.length);
    offset += 4;
    frame.set(session, offset);
    offset += session.length;
  }
  view.setUint32(offset, payload.length);
  offset += 4;
  frame.set(payload, offset);
  return frame;
}

function serverErrorFrame(errorCode: number, payload: object): Uint8Array {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const frame = new Uint8Array(12 + bytes.length);
  const view = new DataView(frame.buffer);
  frame.set([0x11, 0xf0, 0x10, 0x00]);
  view.setUint32(4, errorCode);
  view.setUint32(8, bytes.length);
  frame.set(bytes, 12);
  return frame;
}
