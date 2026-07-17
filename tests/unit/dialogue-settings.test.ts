import { describe, expect, it } from "vitest";
import {
  DEFAULT_DIALOGUE_SELECTION,
  DIALOGUE_MODE_CATALOG,
  parseDialogueSelection
} from "../../src/domain/dialogue-settings.js";

describe("dialogue settings", () => {
  it("offers six distinct playable relationship states", () => {
    expect(DIALOGUE_MODE_CATALOG.map((mode) => mode.id)).toEqual([
      "flirt",
      "argument",
      "sarcasm",
      "gossip",
      "cold_war",
      "confrontation"
    ]);
    expect(new Set(DIALOGUE_MODE_CATALOG.map((mode) => mode.title)).size).toBe(6);
  });

  it("defaults missing settings but rejects unknown modes and intensities", () => {
    expect(parseDialogueSelection({})).toEqual(DEFAULT_DIALOGUE_SELECTION);
    expect(parseDialogueSelection({ mode: "flirt", intensity: "unfiltered" })).toEqual({
      mode: "flirt",
      intensity: "unfiltered"
    });
    expect(parseDialogueSelection({ mode: "insult", intensity: "clear" })).toBeUndefined();
    expect(parseDialogueSelection({ mode: "gossip", intensity: 4 })).toBeUndefined();
  });
});
