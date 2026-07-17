import { describe, expect, it, vi } from "vitest";
import { RemoteBatchSource } from "../../src/web/remote-batch-source.js";

describe("RemoteBatchSource", () => {
  it("calls the browser fetch function without binding it to the source instance", async () => {
    const browserFetch = vi.fn(function (this: unknown) {
      if (this instanceof RemoteBatchSource) {
        throw new TypeError("Illegal invocation");
      }
      return Promise.resolve(
        response(201, { sessionId: "browser-session", batch: wireBatch("browser-batch") })
      );
    });
    vi.stubGlobal("fetch", browserFetch);

    try {
      const source = new RemoteBatchSource();
      await expect(source.next()).resolves.toMatchObject({ batchId: "browser-batch" });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("starts once, requests subsequent batches with only the session id, and decodes PCM", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(response(201, { sessionId: "session-1", batch: wireBatch("b1") }))
      .mockResolvedValueOnce(response(200, { batch: wireBatch("b2") }))
      .mockResolvedValueOnce(response(200, { stopped: true }));
    const source = new RemoteBatchSource({
      fetcher,
      selection: {
        mode: "gossip",
        intensity: "restrained",
        voiceA: "charming_girlfriend",
        voiceB: "refined_yichen"
      }
    });

    const first = await source.next();
    const second = await source.next();
    await source.stop();

    expect(first?.batchId).toBe("b1");
    expect([...first!.pcmByEventId.get("e1")!]).toEqual([1, 2, 3, 4]);
    expect(second?.batchId).toBe("b2");
    expect(fetcher.mock.calls[1]?.[1]?.body).toBe('{"sessionId":"session-1"}');
    expect(fetcher.mock.calls[0]?.[1]?.body).toBe(
      '{"mode":"gossip","intensity":"restrained","voiceA":"charming_girlfriend","voiceB":"refined_yichen"}'
    );
    expect(JSON.stringify(fetcher.mock.calls)).not.toContain("Api-Key");
  });

  it("surfaces the server error code and does not retry implicitly", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      response(503, { error: "DOUBAO_API_KEY_NOT_CONFIGURED" })
    );
    const source = new RemoteBatchSource({ fetcher });

    await expect(source.next()).rejects.toThrow("DOUBAO_API_KEY_NOT_CONFIGURED");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("preserves the upstream failure detail for the hidden director diagnostics", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      response(502, {
        error: "UPSTREAM_FAILURE",
        message: "AI_DIALOGUE_INVALID_TIMING"
      })
    );
    const source = new RemoteBatchSource({ fetcher });

    await expect(source.next()).rejects.toThrow(
      "UPSTREAM_FAILURE:AI_DIALOGUE_INVALID_TIMING"
    );
  });

  it("can stop before starting and returns no further batches", async () => {
    const fetcher = vi.fn();
    const source = new RemoteBatchSource({ fetcher });
    await source.stop();
    await expect(source.next()).resolves.toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects malformed start, next, batch, audio, and generic HTTP responses", async () => {
    await expect(
      new RemoteBatchSource({ fetcher: vi.fn().mockResolvedValue(response(200, {})) }).next()
    ).rejects.toThrow("INVALID_START_RESPONSE");

    const malformedNext = vi
      .fn()
      .mockResolvedValueOnce(response(201, { sessionId: "s", batch: wireBatch("b") }))
      .mockResolvedValueOnce(response(200, "wrong"));
    const nextSource = new RemoteBatchSource({ fetcher: malformedNext });
    await nextSource.next();
    await expect(nextSource.next()).rejects.toThrow("INVALID_NEXT_RESPONSE");

    await expect(
      new RemoteBatchSource({
        fetcher: vi.fn().mockResolvedValue(
          response(201, { sessionId: "s", batch: { batchId: "b", plan: {}, audio: { e: 4 } } })
        )
      }).next()
    ).rejects.toThrow("INVALID_AUDIO:e");

    await expect(
      new RemoteBatchSource({
        fetcher: vi.fn().mockResolvedValue(response(201, { sessionId: "s", batch: null }))
      }).next()
    ).rejects.toThrow("INVALID_BATCH_RESPONSE");

    await expect(
      new RemoteBatchSource({ fetcher: vi.fn().mockResolvedValue(response(502, {})) }).next()
    ).rejects.toThrow("HTTP_502");
  });
});

function wireBatch(batchId: string) {
  return {
    batchId,
    plan: {
      totalDurationMs: 1_000,
      items: [
        {
          kind: "audio",
          eventId: "e1",
          parentEventId: "e1",
          segmentId: "e1-s1",
          speaker: "A",
          text: "测试。",
          durationMs: 1_000,
          pauseBeforeMs: 0,
          overlapPreviousMs: 0,
          startMs: 0,
          endMs: 1_000,
          fadeInMs: 10,
          fadeOutMs: 10
        }
      ]
    },
    audio: { e1: "AQIDBA==" }
  };
}

function response(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body
  } as Response;
}
