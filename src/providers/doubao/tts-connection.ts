import { decodeServerFrame, encodeClientEvent } from "./codec.js";

export interface BinaryTransport {
  send(frame: Uint8Array): void;
  onMessage(handler: (frame: Uint8Array) => void): void;
  onError(handler: (error: Error) => void): void;
}

export interface DoubaoTtsConnectionOptions {
  transport: BinaryTransport;
  speaker: string;
  idFactory: () => string;
  textChunkCharacters?: number;
}

export interface TtsSynthesisJob {
  eventId: string;
  text: string;
  contextTexts: string[];
  speechRate: number;
  loudnessRate: number;
  sectionId?: string;
}

export interface TtsSynthesisResult {
  eventId: string;
  sessionId: string;
  pcm: Uint8Array;
  usage?: { text_words: number };
}

type ConnectionState =
  | "idle"
  | "connecting"
  | "ready"
  | "session_starting"
  | "synthesizing"
  | "disconnecting"
  | "closed";

interface ActiveJob {
  job: TtsSynthesisJob;
  sessionId: string;
  chunks: Uint8Array[];
  resolve: (result: TtsSynthesisResult) => void;
  reject: (error: Error) => void;
}

const EVENT = {
  START_CONNECTION: 1,
  FINISH_CONNECTION: 2,
  CONNECTION_STARTED: 50,
  CONNECTION_FAILED: 51,
  CONNECTION_FINISHED: 52,
  START_SESSION: 100,
  FINISH_SESSION: 102,
  SESSION_STARTED: 150,
  SESSION_CANCELED: 151,
  SESSION_FINISHED: 152,
  SESSION_FAILED: 153,
  TASK_REQUEST: 200,
  TTS_RESPONSE: 352
} as const;

export class DoubaoTtsConnection {
  private state: ConnectionState = "idle";
  private activeJob: ActiveJob | undefined;
  private readonly chunkCharacters: number;
  private connectionPromise: Promise<void> | undefined;
  private resolveConnection: (() => void) | undefined;
  private rejectConnection: ((error: Error) => void) | undefined;
  private disconnectPromise: Promise<void> | undefined;
  private resolveDisconnect: (() => void) | undefined;
  private rejectDisconnect: ((error: Error) => void) | undefined;

  constructor(private readonly options: DoubaoTtsConnectionOptions) {
    this.chunkCharacters = options.textChunkCharacters ?? 12;
    options.transport.onMessage((frame) => this.acceptFrame(frame));
    options.transport.onError((error) => this.handleTransportError(error));
  }

  connect(): Promise<void> {
    if (this.connectionPromise !== undefined) return this.connectionPromise;
    this.connectionPromise = new Promise<void>((resolve, reject) => {
      this.resolveConnection = resolve;
      this.rejectConnection = reject;
    });
    this.state = "connecting";
    this.options.transport.send(
      encodeClientEvent({ eventId: EVENT.START_CONNECTION, payload: {} })
    );
    return this.connectionPromise;
  }

  async synthesize(job: TtsSynthesisJob): Promise<TtsSynthesisResult> {
    if (this.state === "session_starting" || this.state === "synthesizing") {
      throw new Error("TTS_SESSION_BUSY");
    }
    if (this.state !== "ready") {
      throw new Error("TTS_CONNECTION_NOT_READY");
    }

    const sessionId = this.options.idFactory();
    this.state = "session_starting";
    const result = new Promise<TtsSynthesisResult>((resolve, reject) => {
      this.activeJob = { job, sessionId, chunks: [], resolve, reject };
    });
    this.options.transport.send(
      encodeClientEvent({
        eventId: EVENT.START_SESSION,
        sessionId,
        payload: this.createRequestPayload(EVENT.START_SESSION, job)
      })
    );
    return result;
  }

  disconnect(): Promise<void> {
    if (this.activeJob !== undefined) throw new Error("TTS_SESSION_BUSY");
    if (this.state !== "ready") throw new Error("TTS_CONNECTION_NOT_READY");
    if (this.disconnectPromise !== undefined) return this.disconnectPromise;
    this.state = "disconnecting";
    this.disconnectPromise = new Promise<void>((resolve, reject) => {
      this.resolveDisconnect = resolve;
      this.rejectDisconnect = reject;
    });
    this.options.transport.send(
      encodeClientEvent({ eventId: EVENT.FINISH_CONNECTION, payload: {} })
    );
    return this.disconnectPromise;
  }

  private handleFrame(frame: Uint8Array): void {
    const message = decodeServerFrame(frame);
    if (message.errorCode !== undefined) {
      this.handleTransportError(
        protocolFailure(`DOUBAO_SERVER_ERROR_${message.errorCode}`, message.payload)
      );
      return;
    }
    if (message.eventId === EVENT.CONNECTION_STARTED) {
      this.state = "ready";
      this.resolveConnection?.();
      this.resolveConnection = undefined;
      this.rejectConnection = undefined;
      return;
    }
    if (message.eventId === EVENT.CONNECTION_FAILED) {
      this.handleTransportError(protocolFailure("DOUBAO_CONNECTION_FAILED", message.payload));
      return;
    }
    if (message.eventId === EVENT.CONNECTION_FINISHED) {
      this.state = "closed";
      this.resolveDisconnect?.();
      this.resolveDisconnect = undefined;
      this.rejectDisconnect = undefined;
      return;
    }

    const active = this.activeJob;
    if (active === undefined) return;
    if (message.sessionId !== active.sessionId) return;

    if (message.eventId === EVENT.SESSION_STARTED) {
      this.state = "synthesizing";
      for (const text of splitByCharacters(active.job.text, this.chunkCharacters)) {
        this.options.transport.send(
          encodeClientEvent({
            eventId: EVENT.TASK_REQUEST,
            sessionId: active.sessionId,
            payload: this.createRequestPayload(EVENT.TASK_REQUEST, active.job, text)
          })
        );
      }
      this.options.transport.send(
        encodeClientEvent({
          eventId: EVENT.FINISH_SESSION,
          sessionId: active.sessionId,
          payload: { event: EVENT.FINISH_SESSION }
        })
      );
      return;
    }

    if (
      message.eventId === EVENT.SESSION_CANCELED ||
      message.eventId === EVENT.SESSION_FAILED
    ) {
      this.activeJob = undefined;
      this.state = "ready";
      active.reject(
        protocolFailure(
          message.eventId === EVENT.SESSION_CANCELED
            ? "DOUBAO_SESSION_CANCELED"
            : "DOUBAO_SESSION_FAILED",
          message.payload
        )
      );
      return;
    }

    if (message.eventId === EVENT.TTS_RESPONSE && message.payload instanceof Uint8Array) {
      active.chunks.push(message.payload);
      return;
    }

    if (message.eventId === EVENT.SESSION_FINISHED) {
      const usage = extractUsage(message.payload);
      const result: TtsSynthesisResult = {
        eventId: active.job.eventId,
        sessionId: active.sessionId,
        pcm: concatenate(active.chunks),
        ...(usage === undefined ? {} : { usage })
      };
      this.activeJob = undefined;
      this.state = "ready";
      active.resolve(result);
    }
  }

  private acceptFrame(frame: Uint8Array): void {
    try {
      this.handleFrame(frame);
    } catch (error) {
      this.handleTransportError(
        error instanceof Error ? error : new Error("DOUBAO_PROTOCOL_ERROR")
      );
    }
  }

  private handleTransportError(error: Error): void {
    this.state = "closed";
    this.rejectConnection?.(error);
    this.rejectConnection = undefined;
    this.resolveConnection = undefined;
    this.rejectDisconnect?.(error);
    this.rejectDisconnect = undefined;
    this.resolveDisconnect = undefined;
    this.activeJob?.reject(error);
    this.activeJob = undefined;
  }

  private createRequestPayload(
    event: number,
    job: TtsSynthesisJob,
    text?: string
  ): Record<string, unknown> {
    return {
      event,
      req_params: {
        speaker: this.options.speaker,
        audio_params: { format: "pcm", sample_rate: 24_000 },
        speech_rate: job.speechRate,
        loudness_rate: job.loudnessRate,
        context_texts: job.contextTexts,
        ...(job.sectionId === undefined ? {} : { section_id: job.sectionId }),
        ...(text === undefined ? {} : { text })
      }
    };
  }
}

function splitByCharacters(text: string, chunkSize: number): string[] {
  const characters = Array.from(text);
  const chunks: string[] = [];
  for (let index = 0; index < characters.length; index += chunkSize) {
    chunks.push(characters.slice(index, index + chunkSize).join(""));
  }
  return chunks;
}

function concatenate(chunks: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

function extractUsage(payload: unknown): { text_words: number } | undefined {
  if (typeof payload !== "object" || payload === null || !("usage" in payload)) return undefined;
  const usage = payload.usage;
  if (typeof usage !== "object" || usage === null || !("text_words" in usage)) return undefined;
  return typeof usage.text_words === "number" ? { text_words: usage.text_words } : undefined;
}

function protocolFailure(code: string, payload: unknown): Error {
  if (typeof payload === "object" && payload !== null) {
    const detail = payload as Record<string, unknown>;
    for (const key of ["message", "error", "error_message", "reason"] as const) {
      if (typeof detail[key] === "string") {
        return new Error(`${code}: ${detail[key]}`);
      }
    }
  }
  return new Error(code);
}
