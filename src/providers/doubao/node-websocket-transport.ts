import WebSocket from "ws";
import type { BinaryTransport } from "./tts-connection.js";

export interface WebSocketLike {
  on(event: string, handler: (...args: any[]) => void): void;
  send(data: Uint8Array): void;
  close(): void;
}

export interface NodeWebSocketTransportOptions {
  url: string;
  headers: Record<string, string>;
  createSocket?: (url: string, headers: Record<string, string>) => WebSocketLike;
}

export class NodeWebSocketTransport implements BinaryTransport {
  private readonly socket: WebSocketLike;
  private readonly queued: Uint8Array[] = [];
  private open = false;
  private messageHandler: ((frame: Uint8Array) => void) | undefined;
  private errorHandler: ((error: Error) => void) | undefined;

  constructor(options: NodeWebSocketTransportOptions) {
    const createSocket =
      options.createSocket ??
      ((url: string, headers: Record<string, string>) =>
        new WebSocket(url, { headers }) as WebSocketLike);
    this.socket = createSocket(options.url, options.headers);
    this.socket.on("open", () => {
      this.open = true;
      for (const frame of this.queued.splice(0)) this.socket.send(frame);
    });
    this.socket.on("message", (data: unknown) => {
      this.messageHandler?.(toExactUint8Array(data));
    });
    this.socket.on("error", (error: unknown) => {
      this.errorHandler?.(
        error instanceof Error ? error : new Error(String(error))
      );
    });
  }

  send(frame: Uint8Array): void {
    if (this.open) {
      this.socket.send(frame);
      return;
    }
    this.queued.push(new Uint8Array(frame));
  }

  onMessage(handler: (frame: Uint8Array) => void): void {
    this.messageHandler = handler;
  }

  onError(handler: (error: Error) => void): void {
    this.errorHandler = handler;
  }

  close(): void {
    this.socket.close();
  }
}

function toExactUint8Array(data: unknown): Uint8Array {
  if (data instanceof Uint8Array) return Uint8Array.from(data);
  if (data instanceof ArrayBuffer) return new Uint8Array(data).slice();
  if (Array.isArray(data) && data.every((item) => item instanceof Uint8Array)) {
    const length = data.reduce((total, item) => total + item.length, 0);
    const result = new Uint8Array(length);
    let offset = 0;
    for (const item of data) {
      result.set(item, offset);
      offset += item.length;
    }
    return result;
  }
  throw new Error("UNSUPPORTED_WEBSOCKET_MESSAGE");
}
