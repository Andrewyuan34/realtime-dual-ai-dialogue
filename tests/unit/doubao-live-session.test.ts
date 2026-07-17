import { describe, expect, it, vi } from "vitest";
import { DoubaoLiveSession } from "../../src/server/doubao-live-session.js";
import type {
  DialogueBatchGenerator,
  DialogueGenerationContext
} from "../../src/server/dynamic-dialogue-generator.js";

describe("DoubaoLiveSession", () => {
  it("generates a fresh batch before TTS and carries the audible result into the next request", async () => {
    const contexts: DialogueGenerationContext[] = [];
    const generator: DialogueBatchGenerator = {
      generate: async (context) => {
        contexts.push(structuredClone(context));
        return {
          batch: {
            batchId: "live-" + context.batchIndex,
            events: Array.from({ length: 8 }, (_, index) =>
              speak(
                "event-" + context.batchIndex + "-" + index,
                index % 2 === 0 ? "A" : "B",
                "实时内容" + context.batchIndex + "-" + index
              )
            )
          },
          unresolvedTension: "张力" + context.batchIndex,
          relationshipShift: "变化" + context.batchIndex
        };
      }
    };
    const actorA = actor();
    const actorB = actor();
    const closeA = vi.fn();
    const closeB = vi.fn();
    const session = new DoubaoLiveSession({
      actors: { A: actorA, B: actorB },
      transports: { A: { close: closeA }, B: { close: closeB } },
      selection: { mode: "flirt", intensity: "clear" },
      generator
    });

    const first = await session.nextBatch() as {
      batchId: string;
      audio: Record<string, string>;
    };
    const second = await session.nextBatch() as { batchId: string };

    expect(first.batchId).toBe("live-0-part-1");
    expect(Object.keys(first.audio)).toEqual(["event-0-0", "event-0-1"]);
    expect(second.batchId).toBe("live-0-part-2");
    await session.nextBatch();
    await session.nextBatch();
    expect(contexts).toHaveLength(1);

    const fifth = await session.nextBatch() as { batchId: string };
    expect(fifth.batchId).toBe("live-1-part-1");
    expect(contexts[1]?.history.map((line) => line.text)).toEqual(
      Array.from({ length: 8 }, (_, index) => "实时内容0-" + index)
    );
    expect(actorA.synthesize).toHaveBeenCalledTimes(5);
    expect(actorB.synthesize).toHaveBeenCalledTimes(5);
    const sectionIdsA = actorA.synthesize.mock.calls.map(([job]) => job.sectionId);
    const sectionIdsB = actorB.synthesize.mock.calls.map(([job]) => job.sectionId);
    expect(new Set(sectionIdsA).size).toBe(1);
    expect(new Set(sectionIdsB).size).toBe(1);
    expect(sectionIdsA[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(sectionIdsB[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(sectionIdsA[0]).not.toBe(sectionIdsB[0]);

    await session.close();
    expect(actorA.disconnect).toHaveBeenCalledOnce();
    expect(actorB.disconnect).toHaveBeenCalledOnce();
    expect(closeA).toHaveBeenCalledOnce();
    expect(closeB).toHaveBeenCalledOnce();
  });

  it("does not run TTS or a scripted fallback when live generation fails", async () => {
    const actorA = actor();
    const actorB = actor();
    const session = new DoubaoLiveSession({
      actors: { A: actorA, B: actorB },
      transports: { A: { close: vi.fn() }, B: { close: vi.fn() } },
      selection: { mode: "argument", intensity: "unfiltered" },
      generator: {
        generate: async () => {
          throw new Error("ARK_HTTP_429:RateLimitError");
        }
      }
    });

    await expect(session.nextBatch()).rejects.toThrow("ARK_HTTP_429");
    expect(actorA.synthesize).not.toHaveBeenCalled();
    expect(actorB.synthesize).not.toHaveBeenCalled();
  });

  it("prefers exchange streaming so first audio does not wait for all eight lines", async () => {
    const completeGeneration = vi.fn(async () => {
      throw new Error("NON_STREAMING_PATH_MUST_NOT_RUN");
    });
    const generator = {
      generate: completeGeneration,
      async *streamExchanges() {
        yield {
          batchId: "streamed-part-1",
          events: [
            speak("stream-a", "A", "先听见这一句"),
            speak("stream-b", "B", "马上接住下一句")
          ]
        };
        return {
          unresolvedTension: "后面仍在生成",
          relationshipShift: "对话已经开始"
        };
      }
    };
    const session = new DoubaoLiveSession({
      actors: { A: actor(), B: actor() },
      transports: { A: { close: vi.fn() }, B: { close: vi.fn() } },
      selection: { mode: "flirt", intensity: "clear" },
      generator
    });

    await expect(session.nextBatch()).resolves.toMatchObject({
      batchId: "streamed-part-1"
    });
    expect(completeGeneration).not.toHaveBeenCalled();
  });
});

function actor() {
  return {
    synthesize: vi.fn(async (job: { eventId: string; sectionId?: string }) => ({
      eventId: job.eventId,
      sessionId: "tts-" + job.eventId,
      pcm: new Uint8Array([1, 0, 2, 0])
    })),
    disconnect: vi.fn(async () => undefined)
  };
}

function speak(eventId: string, speaker: "A" | "B", text: string) {
  return {
    kind: "speak" as const,
    eventId,
    speaker,
    text,
    primaryEmotion: "nervous",
    emotionIntensity: 0.6,
    pace: 0,
    volume: 0,
    pauseBeforeMs: 0,
    overlapPreviousMs: 0,
    behavior: "等待回应"
  };
}
