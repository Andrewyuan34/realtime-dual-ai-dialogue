import { describe, expect, it, vi } from "vitest";
import { RollingDialogueDirector } from "../../src/server/rolling-dialogue-director.js";
import type {
  DialogueBatchGenerator,
  DialogueGenerationContext
} from "../../src/server/dynamic-dialogue-generator.js";

describe("RollingDialogueDirector", () => {
  it("feeds each generated batch back into the next real-time generation request", async () => {
    const contexts: DialogueGenerationContext[] = [];
    const generate = vi.fn(async (context: DialogueGenerationContext) => {
      contexts.push(structuredClone(context));
      const index = context.batchIndex;
      return {
        batch: {
          batchId: "generated-" + index,
          events: [
            speak("a-" + index, "A", "A动态内容" + index),
            speak("b-" + index, "B", "B动态内容" + index)
          ]
        },
        unresolvedTension: "动态张力" + index,
        relationshipShift: "动态变化" + index
      };
    });
    const director = new RollingDialogueDirector(
      { generate } satisfies DialogueBatchGenerator,
      { mode: "flirt", intensity: "clear" }
    );

    expect((await director.next()).batchId).toBe("generated-0");
    expect((await director.next()).batchId).toBe("generated-1");

    expect(contexts[0]).toMatchObject({ batchIndex: 0, history: [], unresolvedTension: "" });
    expect(contexts[1]).toMatchObject({
      batchIndex: 1,
      unresolvedTension: "动态张力0",
      history: [
        { speaker: "A", text: "A动态内容0", primaryEmotion: "hurt" },
        { speaker: "B", text: "B动态内容0", primaryEmotion: "hurt" }
      ]
    });
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("keeps only the latest 24 audible lines so the prompt remains bounded", async () => {
    const contexts: DialogueGenerationContext[] = [];
    const generator: DialogueBatchGenerator = {
      generate: async (context) => {
        contexts.push(structuredClone(context));
        return {
          batch: {
            batchId: "b-" + context.batchIndex,
            events: Array.from({ length: 8 }, (_, index) =>
              speak(
                context.batchIndex + "-" + index,
                index % 2 === 0 ? "A" : "B",
                "line-" + context.batchIndex + "-" + index
              )
            )
          },
          unresolvedTension: "still live",
          relationshipShift: "small shift"
        };
      }
    };
    const director = new RollingDialogueDirector(generator, {
      mode: "gossip",
      intensity: "restrained"
    });

    for (let index = 0; index < 5; index += 1) await director.next();

    expect(contexts[4]?.history).toHaveLength(24);
    expect(contexts[4]?.history[0]?.text).toBe("line-1-0");
    expect(contexts[4]?.history.at(-1)?.text).toBe("line-3-7");
  });
});

function speak(eventId: string, speaker: "A" | "B", text: string) {
  return {
    kind: "speak" as const,
    eventId,
    speaker,
    text,
    primaryEmotion: "hurt",
    emotionIntensity: 0.6,
    pace: 0,
    volume: 0,
    pauseBeforeMs: 0,
    overlapPreviousMs: 0,
    behavior: "自然回应"
  };
}
