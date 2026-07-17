import { describe, expect, it, vi } from "vitest";
import {
  RecoveringTtsActor,
  type TtsActorConnectionHandle
} from "../../src/server/recovering-tts-actor.js";
import type { TtsSynthesisJob } from "../../src/providers/doubao/tts-connection.js";

describe("RecoveringTtsActor", () => {
  it("recreates its websocket connection after an empty audio result", async () => {
    const first = handle(new Uint8Array());
    const second = handle(new Uint8Array([1, 0, 2, 0]));
    const factory = vi.fn()
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(second);
    const actor = new RecoveringTtsActor(factory);
    const job = synthesisJob();

    await actor.connect();
    const result = await actor.synthesize(job);

    expect(result.pcm).toEqual(new Uint8Array([1, 0, 2, 0]));
    expect(factory).toHaveBeenCalledTimes(2);
    expect(first.connection.disconnect).toHaveBeenCalledOnce();
    expect(first.transport.close).toHaveBeenCalledOnce();
    expect(second.connection.connect).toHaveBeenCalledOnce();
    expect(second.connection.synthesize).toHaveBeenCalledWith(job);
  });

  it("keeps a healthy connection and delegates graceful shutdown", async () => {
    const healthy = handle(new Uint8Array([1, 0]));
    const factory = vi.fn(() => healthy);
    const actor = new RecoveringTtsActor(factory);

    await actor.connect();
    await actor.synthesize(synthesisJob());
    await actor.disconnect();
    actor.close();

    expect(factory).toHaveBeenCalledOnce();
    expect(healthy.connection.disconnect).toHaveBeenCalledOnce();
    expect(healthy.transport.close).toHaveBeenCalledOnce();
  });
});

function handle(pcm: Uint8Array): TtsActorConnectionHandle {
  return {
    connection: {
      connect: vi.fn(async () => undefined),
      synthesize: vi.fn(async (job: TtsSynthesisJob) => ({
        eventId: job.eventId,
        sessionId: "tts-session",
        pcm
      })),
      disconnect: vi.fn(async () => undefined)
    },
    transport: { close: vi.fn() }
  };
}

function synthesisJob(): TtsSynthesisJob {
  return {
    eventId: "line-1",
    text: "这句话需要被读出来。",
    contextTexts: ["认真地说。"],
    speechRate: 0,
    loudnessRate: 0,
    sectionId: "actor-context"
  };
}
