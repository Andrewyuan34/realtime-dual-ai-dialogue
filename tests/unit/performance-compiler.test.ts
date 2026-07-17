import { describe, expect, it } from "vitest";
import { compileSpeakEvent } from "../../src/performance/compiler.js";

describe("compileSpeakEvent", () => {
  it("compiles suppressed anger into provider-neutral voice controls", () => {
    expect(
      compileSpeakEvent({
        eventId: "event-1",
        speaker: "A",
        text: "我没事，你继续说。",
        primaryEmotion: "suppressed_anger",
        emotionIntensity: 0.8,
        pace: -8,
        volume: -5,
        pauseBeforeMs: 450,
        overlapPreviousMs: 0
      })
    ).toEqual({
      eventId: "event-1",
      speaker: "A",
      text: "我没事，你继续说。",
      contextTexts: ["表面平静，但明显在压抑愤怒；语气克制、紧绷，不要喊叫。"],
      speechRate: -8,
      loudnessRate: -5,
      timeline: {
        pauseBeforeMs: 450,
        overlapPreviousMs: 0
      }
    });
  });

  it("clamps provider controls even when an unchecked caller exceeds safe limits", () => {
    const result = compileSpeakEvent({
      eventId: "event-2",
      speaker: "B",
      text: "等等。",
      primaryEmotion: "impatient",
      emotionIntensity: 1,
      pace: 100,
      volume: -100,
      pauseBeforeMs: 0,
      overlapPreviousMs: 120
    });

    expect(result.speechRate).toBe(35);
    expect(result.loudnessRate).toBe(-20);
    expect(result.timeline.overlapPreviousMs).toBe(120);
  });

  it("never leaks an internal emotion label into spoken text", () => {
    const result = compileSpeakEvent({
      eventId: "event-3",
      speaker: "A",
      text: "你先让我想一下。",
      primaryEmotion: "nervous",
      emotionIntensity: 0.5,
      pace: -12,
      volume: -4,
      pauseBeforeMs: 700,
      overlapPreviousMs: 0
    });

    expect(result.text).toBe("你先让我想一下。");
    expect(result.text).not.toContain("nervous");
  });

  it.each([
    "curious",
    "happy",
    "sad",
    "angry",
    "sarcastic",
    "disgusted",
    "serious",
    "surprised"
  ])("maps generated %s emotion into an explicit TTS performance direction", (emotion) => {
    const result = compileSpeakEvent({
      eventId: "generated-emotion",
      speaker: "A",
      text: "这是实时生成的台词。",
      primaryEmotion: emotion,
      emotionIntensity: 0.7,
      pace: 0,
      volume: 0,
      pauseBeforeMs: 0,
      overlapPreviousMs: 0
    });

    expect(result.contextTexts[0]).not.toBe(
      "根据台词语义自然表达当前情绪，不要读出任何控制说明。"
    );
  });

  it("uses a safe fallback style and clamps invalid timeline controls", () => {
    const result = compileSpeakEvent({
      eventId: "event-4",
      speaker: "B",
      text: "我还不知道该怎么形容。",
      primaryEmotion: "unmapped_private_emotion",
      emotionIntensity: 0.4,
      pace: 0,
      volume: 0,
      pauseBeforeMs: -50,
      overlapPreviousMs: 999
    });

    expect(result.contextTexts).toEqual([
      "根据台词语义自然表达当前情绪，不要读出任何控制说明。"
    ]);
    expect(result.timeline).toEqual({ pauseBeforeMs: 0, overlapPreviousMs: 350 });
  });
});
