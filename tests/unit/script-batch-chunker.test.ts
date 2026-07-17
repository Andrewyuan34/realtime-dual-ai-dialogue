import { describe, expect, it } from "vitest";
import { splitIntoExchangeBatches } from "../../src/server/script-batch-chunker.js";
import type { ScriptBatch } from "../../src/server/live-batch-assembler.js";

describe("splitIntoExchangeBatches", () => {
  it("keeps one generated four-exchange batch but exposes one playable exchange at a time", () => {
    const source: ScriptBatch = {
      batchId: "ai-argument-clear-001",
      events: [
        speak("a1", "A"),
        speak("b1", "B"),
        { kind: "silence", eventId: "s1", durationMs: 600, meaning: "等一句真话" },
        speak("a2", "A"),
        speak("b2", "B"),
        speak("a3", "A"),
        speak("b3", "B"),
        speak("a4", "A"),
        speak("b4", "B")
      ]
    };

    const chunks = splitIntoExchangeBatches(source);

    expect(chunks.map((chunk) => chunk.batchId)).toEqual([
      "ai-argument-clear-001-part-1",
      "ai-argument-clear-001-part-2",
      "ai-argument-clear-001-part-3",
      "ai-argument-clear-001-part-4"
    ]);
    expect(
      chunks.map((chunk) => chunk.events.filter((event) => event.kind === "speak").length)
    ).toEqual([2, 2, 2, 2]);
    expect(chunks[0]?.events.at(-1)).toMatchObject({
      kind: "silence",
      eventId: "s1"
    });
    expect(chunks.flatMap((chunk) => chunk.events)).toEqual(source.events);
  });

  it("rejects a generated batch that is not a complete set of four exchanges", () => {
    expect(() =>
      splitIntoExchangeBatches({
        batchId: "bad",
        events: [speak("a1", "A"), speak("b1", "B")]
      })
    ).toThrow("AI_DIALOGUE_EXCHANGE_COUNT_INVALID");
  });
});

function speak(eventId: string, speaker: "A" | "B") {
  return {
    kind: "speak" as const,
    eventId,
    speaker,
    text: eventId,
    primaryEmotion: "serious",
    emotionIntensity: 0.6,
    pace: 0,
    volume: 0,
    pauseBeforeMs: 0,
    overlapPreviousMs: 0,
    behavior: "继续对话"
  };
}
