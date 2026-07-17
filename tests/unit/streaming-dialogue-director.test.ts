import { describe, expect, it } from "vitest";
import { StreamingDialogueDirector } from "../../src/server/streaming-dialogue-director.js";
import type {
  DialogueExchangeGenerator,
  DialogueGenerationContext
} from "../../src/server/dynamic-dialogue-generator.js";

describe("StreamingDialogueDirector", () => {
  it("serves four streamed exchanges from one model call, then continues with audible history", async () => {
    const contexts: DialogueGenerationContext[] = [];
    const generator: DialogueExchangeGenerator = {
      async *streamExchanges(context) {
        contexts.push(structuredClone(context));
        for (let part = 1; part <= 4; part += 1) {
          yield {
            batchId: "generation-" + context.batchIndex + "-part-" + part,
            events: [
              speak(context.batchIndex, part, 0, "A"),
              speak(context.batchIndex, part, 1, "B")
            ]
          };
        }
        return {
          unresolvedTension: "stream-tension-" + context.batchIndex,
          relationshipShift: "stream-shift-" + context.batchIndex
        };
      }
    };
    const director = new StreamingDialogueDirector(generator, {
      mode: "sarcasm",
      intensity: "clear"
    });

    const firstGeneration = [];
    for (let index = 0; index < 4; index += 1) {
      firstGeneration.push((await director.next()).batchId);
    }
    expect(firstGeneration).toEqual([
      "generation-0-part-1",
      "generation-0-part-2",
      "generation-0-part-3",
      "generation-0-part-4"
    ]);
    expect(contexts).toHaveLength(1);

    expect((await director.next()).batchId).toBe("generation-1-part-1");
    expect(contexts[1]).toMatchObject({
      batchIndex: 1,
      unresolvedTension: "stream-tension-0"
    });
    expect(contexts[1]?.history.map((line) => line.text)).toEqual(
      Array.from({ length: 8 }, (_, index) => "live-0-" + (Math.floor(index / 2) + 1) + "-" + (index % 2))
    );
  });
});

function speak(
  generation: number,
  part: number,
  line: number,
  speaker: "A" | "B"
) {
  return {
    kind: "speak" as const,
    eventId: generation + "-" + part + "-" + line,
    speaker,
    text: "live-" + generation + "-" + part + "-" + line,
    primaryEmotion: "serious",
    emotionIntensity: 0.6,
    pace: 0,
    volume: 0,
    pauseBeforeMs: 0,
    overlapPreviousMs: 0,
    behavior: "继续推进"
  };
}
