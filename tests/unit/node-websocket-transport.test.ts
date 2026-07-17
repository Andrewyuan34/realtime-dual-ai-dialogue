import { describe, expect, it } from "vitest";
import {
  NodeWebSocketTransport,
  type WebSocketLike
} from "../../src/providers/doubao/node-websocket-transport.js";

describe("NodeWebSocketTransport", () => {
  it("queues protocol frames until the network socket is open", () => {
    const socket = new FakeSocket();
    const transport = new NodeWebSocketTransport({
      url: "wss://example.invalid",
      headers: { "X-Api-Key": "secret" },
      createSocket: () => socket
    });
    transport.send(new Uint8Array([1, 2, 3]));
    expect(socket.sent).toEqual([]);

    socket.emit("open");
    expect(socket.sent).toEqual([new Uint8Array([1, 2, 3])]);
  });

  it("forwards binary messages as an exact Uint8Array view", () => {
    const socket = new FakeSocket();
    const transport = new NodeWebSocketTransport({
      url: "wss://example.invalid",
      headers: {},
      createSocket: () => socket
    });
    const received: Uint8Array[] = [];
    transport.onMessage((frame) => received.push(frame));

    const backing = new Uint8Array([9, 1, 2, 3, 9]);
    socket.emit("message", backing.subarray(1, 4));
    expect(received).toEqual([new Uint8Array([1, 2, 3])]);
  });

  it("closes the underlying socket", () => {
    const socket = new FakeSocket();
    const transport = new NodeWebSocketTransport({
      url: "wss://example.invalid",
      headers: {},
      createSocket: () => socket
    });

    transport.close();
    expect(socket.closed).toBe(true);
  });

  it("forwards network and authentication errors", () => {
    const socket = new FakeSocket();
    const transport = new NodeWebSocketTransport({
      url: "wss://example.invalid",
      headers: {},
      createSocket: () => socket
    });
    const received: Error[] = [];
    transport.onError((error) => received.push(error));

    socket.emit("error", new Error("401 Unauthorized"));

    expect(received.map((error) => error.message)).toEqual(["401 Unauthorized"]);
  });

  it("normalizes ArrayBuffer and fragmented binary messages", () => {
    const socket = new FakeSocket();
    const transport = new NodeWebSocketTransport({
      url: "wss://example.invalid",
      headers: {},
      createSocket: () => socket
    });
    const received: Uint8Array[] = [];
    transport.onMessage((frame) => received.push(frame));

    socket.emit("message", new Uint8Array([4, 5]).buffer);
    socket.emit("message", [new Uint8Array([6]), new Uint8Array([7, 8])]);

    expect(received).toEqual([
      new Uint8Array([4, 5]),
      new Uint8Array([6, 7, 8])
    ]);
  });

  it("sends immediately after opening and rejects unsupported message shapes", () => {
    const socket = new FakeSocket();
    const transport = new NodeWebSocketTransport({
      url: "wss://example.invalid",
      headers: {},
      createSocket: () => socket
    });
    transport.onMessage(() => undefined);
    socket.emit("open");
    transport.send(new Uint8Array([9]));

    expect(socket.sent).toEqual([new Uint8Array([9])]);
    expect(() => socket.emit("message", "not binary")).toThrow(
      "UNSUPPORTED_WEBSOCKET_MESSAGE"
    );
  });

  it("normalizes non-Error socket failures", () => {
    const socket = new FakeSocket();
    const transport = new NodeWebSocketTransport({
      url: "wss://example.invalid",
      headers: {},
      createSocket: () => socket
    });
    const received: Error[] = [];
    transport.onError((error) => received.push(error));

    socket.emit("error", "connection reset");

    expect(received[0]?.message).toBe("connection reset");
  });
});

class FakeSocket implements WebSocketLike {
  sent: Uint8Array[] = [];
  closed = false;
  private handlers = new Map<string, Array<(...args: any[]) => void>>();

  on(event: string, handler: (...args: any[]) => void): void {
    const current = this.handlers.get(event) ?? [];
    current.push(handler);
    this.handlers.set(event, current);
  }

  send(data: Uint8Array): void {
    this.sent.push(new Uint8Array(data));
  }

  close(): void {
    this.closed = true;
  }

  emit(event: string, ...args: any[]): void {
    for (const handler of this.handlers.get(event) ?? []) handler(...args);
  }
}
