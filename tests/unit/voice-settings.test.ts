import { describe, expect, it } from "vitest";
import {
  DEFAULT_VOICE_SELECTION,
  VOICE_PRESET_CATALOG,
  assignActorVoice,
  getVoicePreset,
  parseVoiceSelection
} from "../../src/domain/voice-settings.js";

describe("voice settings", () => {
  it("offers a curated seed-tts-2.0 cast without exposing provider ids to the UI", () => {
    expect(VOICE_PRESET_CATALOG.map((voice) => voice.id)).toEqual([
      "cool_sister",
      "vivi",
      "charming_girlfriend",
      "smooth_female",
      "refined_yichen",
      "dayi"
    ]);
    expect(VOICE_PRESET_CATALOG.some((voice) => voice.gender === "female")).toBe(true);
    expect(VOICE_PRESET_CATALOG.some((voice) => voice.gender === "male")).toBe(true);
    expect(getVoicePreset("vivi").speaker).toBe("zh_female_vv_uranus_bigtts");
  });

  it("defaults missing voices but rejects unknown or duplicated cast choices", () => {
    expect(parseVoiceSelection({})).toEqual(DEFAULT_VOICE_SELECTION);
    expect(parseVoiceSelection({ voiceA: "vivi", voiceB: "dayi" })).toEqual({
      voiceA: "vivi",
      voiceB: "dayi"
    });
    expect(parseVoiceSelection({ voiceA: "unknown", voiceB: "dayi" })).toBeUndefined();
    expect(parseVoiceSelection({ voiceA: "vivi", voiceB: "vivi" })).toBeUndefined();
  });

  it("swaps the cast when an actor chooses the other actor's voice", () => {
    expect(assignActorVoice(DEFAULT_VOICE_SELECTION, "A", "refined_yichen")).toEqual({
      voiceA: "refined_yichen",
      voiceB: "cool_sister"
    });
  });
});
