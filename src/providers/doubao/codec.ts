export interface ClientEventInput {
  eventId: number;
  sessionId?: string;
  payload: unknown;
}

export type DecodedServerFrame = {
  protocolVersion: number;
  messageType: number;
  flags: number;
  eventId: number;
  errorCode?: number;
  connectionId?: string;
  sessionId?: string;
  serialization: "raw" | "json";
  compression: "none";
  payload: unknown;
};

export class DoubaoFrameError extends Error {
  constructor(
    readonly code: string,
    message = code
  ) {
    super(message);
    this.name = "DoubaoFrameError";
  }
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const CLIENT_JSON_HEADER = new Uint8Array([0x11, 0x14, 0x10, 0x00]);

export function encodeClientEvent(input: ClientEventInput): Uint8Array {
  const payloadBytes = encoder.encode(JSON.stringify(input.payload));
  const sessionBytes =
    input.sessionId === undefined ? undefined : encoder.encode(input.sessionId);
  const totalLength =
    CLIENT_JSON_HEADER.length +
    4 +
    (sessionBytes === undefined ? 0 : 4 + sessionBytes.length) +
    4 +
    payloadBytes.length;
  const frame = new Uint8Array(totalLength);
  const view = new DataView(frame.buffer);
  frame.set(CLIENT_JSON_HEADER, 0);
  let offset = CLIENT_JSON_HEADER.length;
  view.setUint32(offset, input.eventId);
  offset += 4;

  if (sessionBytes !== undefined) {
    view.setUint32(offset, sessionBytes.length);
    offset += 4;
    frame.set(sessionBytes, offset);
    offset += sessionBytes.length;
  }

  view.setUint32(offset, payloadBytes.length);
  offset += 4;
  frame.set(payloadBytes, offset);
  return frame;
}

export function decodeServerFrame(frame: Uint8Array): DecodedServerFrame {
  if (frame.byteLength < 12) {
    throw new DoubaoFrameError("FRAME_TOO_SHORT");
  }

  const firstByte = frame[0]!;
  const protocolVersion = firstByte >> 4;
  const headerSize = (firstByte & 0x0f) * 4;
  if (headerSize < 4 || frame.byteLength < headerSize + 8) {
    throw new DoubaoFrameError("INVALID_HEADER_SIZE");
  }

  const secondByte = frame[1]!;
  const messageType = secondByte >> 4;
  const flags = secondByte & 0x0f;

  const thirdByte = frame[2]!;
  const serializationCode = thirdByte >> 4;
  const compressionCode = thirdByte & 0x0f;
  if (compressionCode !== 0) {
    throw new DoubaoFrameError("UNSUPPORTED_COMPRESSION");
  }
  if (serializationCode !== 0 && serializationCode !== 1) {
    throw new DoubaoFrameError("UNSUPPORTED_SERIALIZATION");
  }

  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  let offset = headerSize;
  if (messageType === 0x0f) {
    const errorCode = readUint32(view, offset, frame.byteLength);
    offset += 4;
    const payloadLength = readUint32(view, offset, frame.byteLength);
    offset += 4;
    ensureAvailable(offset, payloadLength, frame.byteLength);
    const payloadBytes = frame.slice(offset, offset + payloadLength);
    const serialization = serializationCode === 1 ? "json" : "raw";
    return {
      protocolVersion,
      messageType,
      flags,
      eventId: -1,
      errorCode,
      serialization,
      compression: "none",
      payload: decodePayload(payloadBytes, serialization)
    };
  }
  if ((flags & 0x04) === 0) {
    throw new DoubaoFrameError("EVENT_FLAG_REQUIRED");
  }
  const eventId = readUint32(view, offset, frame.byteLength);
  offset += 4;

  let connectionId: string | undefined;
  if (isServerConnectionEvent(eventId)) {
    const connectionLength = readUint32(view, offset, frame.byteLength);
    offset += 4;
    ensureAvailable(offset, connectionLength, frame.byteLength);
    connectionId = decoder.decode(
      frame.subarray(offset, offset + connectionLength)
    );
    offset += connectionLength;
  }

  let sessionId: string | undefined;
  if (eventId >= 100) {
    const sessionLength = readUint32(view, offset, frame.byteLength);
    offset += 4;
    ensureAvailable(offset, sessionLength, frame.byteLength);
    sessionId = decoder.decode(frame.subarray(offset, offset + sessionLength));
    offset += sessionLength;
  }

  const payloadLength = readUint32(view, offset, frame.byteLength);
  offset += 4;
  ensureAvailable(offset, payloadLength, frame.byteLength);
  const payloadBytes = frame.slice(offset, offset + payloadLength);
  const serialization = serializationCode === 1 ? "json" : "raw";
  const payload = decodePayload(payloadBytes, serialization);

  return {
    protocolVersion,
    messageType,
    flags,
    eventId,
    ...(connectionId === undefined ? {} : { connectionId }),
    ...(sessionId === undefined ? {} : { sessionId }),
    serialization,
    compression: "none",
    payload
  };
}

function decodePayload(
  payloadBytes: Uint8Array,
  serialization: "raw" | "json"
): unknown {
  if (serialization === "raw") return payloadBytes;
  try {
    return JSON.parse(decoder.decode(payloadBytes));
  } catch (error) {
    throw new DoubaoFrameError(
      "INVALID_JSON_PAYLOAD",
      error instanceof Error ? error.message : "INVALID_JSON_PAYLOAD"
    );
  }
}

function isServerConnectionEvent(eventId: number): boolean {
  return eventId === 50 || eventId === 51 || eventId === 52;
}

export function tryDecodeServerFrame(
  frame: Uint8Array
): { ok: true; value: DecodedServerFrame } | { ok: false; error: DoubaoFrameError } {
  try {
    return { ok: true, value: decodeServerFrame(frame) };
  } catch (error) {
    if (error instanceof DoubaoFrameError) return { ok: false, error };
    return {
      ok: false,
      error: new DoubaoFrameError(
        "UNKNOWN_FRAME_ERROR",
        error instanceof Error ? error.message : "UNKNOWN_FRAME_ERROR"
      )
    };
  }
}

function readUint32(view: DataView, offset: number, frameLength: number): number {
  ensureAvailable(offset, 4, frameLength);
  return view.getUint32(offset);
}

function ensureAvailable(offset: number, length: number, frameLength: number): void {
  if (offset < 0 || length < 0 || offset + length > frameLength) {
    throw new DoubaoFrameError("TRUNCATED_FRAME");
  }
}
