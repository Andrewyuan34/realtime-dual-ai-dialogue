import { describe, expect, it } from "vitest";
import { parsePerformanceBatch } from "../../src/domain/performance-score.js";

const validBatch = {
  schemaVersion: "1.0",
  batchId: "batch-0001",
  previousBatchId: null,
  beats: [
    {
      beatId: "beat-1",
      type: "exchange",
      events: [
        {
          kind: "speak",
          eventId: "event-1",
          speaker: "A",
          segments: [{ segmentId: "event-1-segment-1", text: "我其实早就知道了。" }],
          primaryEmotion: "nervous",
          emotionIntensity: 0.45,
          subtext: "试探对方是否知情",
          pace: -10,
          volume: -5,
          pauseBeforeMs: 300,
          overlapPreviousMs: 0,
          resumable: false
        }
      ]
    }
  ]
};

describe("parsePerformanceBatch", () => {
  it("accepts a minimal valid performance batch", () => {
    expect(parsePerformanceBatch(validBatch)).toEqual(validBatch);
  });

  it("rejects a silence longer than 700ms when no dramatic meaning is provided", () => {
    const batch = structuredClone(validBatch);
    batch.beats[0] = {
      beatId: "beat-1",
      type: "silence",
      events: [
        {
          kind: "silence",
          eventId: "silence-1",
          durationMs: 1200,
          owner: "A",
          breakable: false
        }
      ]
    } as never;

    expect(() => parsePerformanceBatch(batch)).toThrow(/SILENCE_MEANING_REQUIRED/);
  });

  it("rejects overlap above the 350ms hard limit", () => {
    const batch = structuredClone(validBatch);
    const event = batch.beats[0]?.events[0];
    if (event?.kind === "speak") event.overlapPreviousMs = 351;

    expect(() => parsePerformanceBatch(batch)).toThrow(/OVERLAP_OUT_OF_RANGE/);
  });

  it("rejects an interruption that targets an unknown event", () => {
    const batch = structuredClone(validBatch);
    const event = batch.beats[0]?.events[0] as
      | (typeof validBatch.beats)[number]["events"][number] & {
          interruptTargetEventId?: string;
        }
      | undefined;
    if (event !== undefined) event.interruptTargetEventId = "missing-event";

    expect(() => parsePerformanceBatch(batch)).toThrow(/INTERRUPT_TARGET_NOT_FOUND/);
  });

  it("rejects duplicate event ids across beats", () => {
    const batch = structuredClone(validBatch);
    batch.beats.push(structuredClone(batch.beats[0]!));
    batch.beats[1]!.beatId = "beat-2";

    expect(() => parsePerformanceBatch(batch)).toThrow(/DUPLICATE_EVENT_ID/);
  });
});
