import { describe, expect, it } from "vitest";
import {
  decodeServerFrame,
  encodeClientEvent,
  tryDecodeServerFrame
} from "../../src/providers/doubao/codec.js";

describe("encodeClientEvent", () => {
  it("matches the official StartConnection golden frame", () => {
    expect(
      Array.from(
        encodeClientEvent({
          eventId: 1,
          payload: {}
        })
      )
    ).toEqual([17, 20, 16, 0, 0, 0, 0, 1, 0, 0, 0, 2, 123, 125]);
  });

  it("encodes a session event with its UTF-8 session id and JSON payload", () => {
    const frame = encodeClientEvent({
      eventId: 500,
      sessionId: "session-一",
      payload: { start: true, content: "你好", end: true }
    });
    const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);

    expect(view.getUint32(4)).toBe(500);
    const sessionByteLength = view.getUint32(8);
    expect(sessionByteLength).toBe(new TextEncoder().encode("session-一").byteLength);
    expect(new TextDecoder().decode(frame.subarray(12, 12 + sessionByteLength))).toBe(
      "session-一"
    );
    const payloadLengthOffset = 12 + sessionByteLength;
    const payloadLength = view.getUint32(payloadLengthOffset);
    expect(
      JSON.parse(
        new TextDecoder().decode(
          frame.subarray(payloadLengthOffset + 4, payloadLengthOffset + 4 + payloadLength)
        )
      )
    ).toEqual({ start: true, content: "你好", end: true });
  });
});

describe("decodeServerFrame", () => {
  it("decodes a server error frame that has no event flag", () => {
    const payload = new TextEncoder().encode(JSON.stringify({ message: "rate limited" }));
    const frame = new Uint8Array(12 + payload.length);
    const view = new DataView(frame.buffer);
    frame.set([0x11, 0xf0, 0x10, 0x00]);
    view.setUint32(4, 429);
    view.setUint32(8, payload.length);
    frame.set(payload, 12);

    expect(decodeServerFrame(frame)).toMatchObject({
      messageType: 15,
      eventId: -1,
      errorCode: 429,
      payload: { message: "rate limited" }
    });
  });
  it("decodes a connection-level JSON event", () => {
    const frame = serverFrame({ eventId: 50, payload: {}, serialization: 1 });

    expect(decodeServerFrame(frame)).toEqual({
      protocolVersion: 1,
      messageType: 9,
      flags: 4,
      eventId: 50,
      connectionId: "connect-fixed",
      serialization: "json",
      compression: "none",
      payload: {}
    });
  });

  it("decodes binary PCM from a session-level TTSResponse event", () => {
    const audio = new Uint8Array([1, 2, 3, 4]);
    const frame = serverFrame({
      eventId: 352,
      sessionId: "session-1",
      payload: audio,
      serialization: 0,
      messageType: 11
    });

    expect(decodeServerFrame(frame)).toEqual({
      protocolVersion: 1,
      messageType: 11,
      flags: 4,
      eventId: 352,
      sessionId: "session-1",
      serialization: "raw",
      compression: "none",
      payload: audio
    });
  });

  it("rejects a truncated payload instead of reading beyond the frame", () => {
    const valid = serverFrame({ eventId: 50, payload: { ok: true }, serialization: 1 });

    expect(() => decodeServerFrame(valid.subarray(0, valid.length - 1))).toThrow(
      /TRUNCATED_FRAME/
    );
  });

  it("returns a structured failure for arbitrary invalid bytes", () => {
    const result = tryDecodeServerFrame(new Uint8Array([255, 1, 2]));

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FRAME_TOO_SHORT");
  });

  it.each([
    { name: "invalid header size", index: 0, value: 0x10, error: "INVALID_HEADER_SIZE" },
    { name: "missing event flag", index: 1, value: 0x90, error: "EVENT_FLAG_REQUIRED" },
    { name: "unsupported compression", index: 2, value: 0x11, error: "UNSUPPORTED_COMPRESSION" },
    { name: "unsupported serialization", index: 2, value: 0x20, error: "UNSUPPORTED_SERIALIZATION" }
  ])("rejects $name", ({ index, value, error }) => {
    const frame = serverFrame({ eventId: 50, payload: {}, serialization: 1 });
    frame[index] = value;

    expect(() => decodeServerFrame(frame)).toThrow(new RegExp(error));
  });

  it("rejects malformed JSON with a structured codec error", () => {
    const frame = serverFrame({
      eventId: 50,
      payload: new TextEncoder().encode("{"),
      serialization: 1
    });

    expect(() => decodeServerFrame(frame)).toThrow();
    const result = tryDecodeServerFrame(frame);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("INVALID_JSON_PAYLOAD");
  });

  it("returns a structured success for a valid frame", () => {
    const result = tryDecodeServerFrame(
      serverFrame({ eventId: 50, payload: { ready: true }, serialization: 1 })
    );

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.payload).toEqual({ ready: true });
  });
});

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
    4 +
    4 +
    (connection === undefined ? 0 : 4 + connection.length) +
    (session === undefined ? 0 : 4 + session.length) +
    4 +
    payload.length;
  const frame = new Uint8Array(length);
  const view = new DataView(frame.buffer);
  frame.set([
    0x11,
    ((options.messageType ?? 9) << 4) | 0x04,
    options.serialization << 4,
    0
  ]);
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
