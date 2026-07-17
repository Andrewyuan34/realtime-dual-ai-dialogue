import { describe, expect, it } from "vitest";
import {
  applyEmotionalDelta,
  type CharacterEmotionalState
} from "../../src/domain/emotion-state.js";

const initial: CharacterEmotionalState = {
  valence: 0,
  arousal: 0.4,
  trust: 0.5,
  dominance: 0.5,
  restraint: 0.7
};

describe("applyEmotionalDelta", () => {
  it("applies a legal incremental emotional change", () => {
    expect(
      applyEmotionalDelta(initial, {
        valence: -0.2,
        arousal: 0.2,
        trust: -0.1,
        dominance: 0.1,
        restraint: -0.1
      })
    ).toEqual({
      valence: -0.2,
      arousal: 0.6,
      trust: 0.4,
      dominance: 0.6,
      restraint: 0.6
    });
  });

  it("rejects a large emotional jump without a major trigger", () => {
    expect(() =>
      applyEmotionalDelta(initial, {
        valence: -0.7,
        arousal: 0,
        trust: 0,
        dominance: 0,
        restraint: 0
      })
    ).toThrow(/EMOTIONAL_INERTIA_EXCEEDED/);
  });

  it("rejects a declared major trigger without evidence", () => {
    expect(() =>
      applyEmotionalDelta(
        initial,
        {
          valence: -0.7,
          arousal: 0,
          trust: 0,
          dominance: 0,
          restraint: 0
        },
        { majorTrigger: true, evidence: "" }
      )
    ).toThrow(/MAJOR_TRIGGER_EVIDENCE_REQUIRED/);
  });

  it("allows a large emotional jump when a major trigger has evidence", () => {
    expect(
      applyEmotionalDelta(
        initial,
        {
          valence: -0.7,
          arousal: 0.5,
          trust: -0.4,
          dominance: 0.2,
          restraint: -0.3
        },
        { majorTrigger: true, evidence: "B 当场出示了 A 隐藏的信件。" }
      )
    ).toEqual({
      valence: -0.7,
      arousal: 0.9,
      trust: 0.1,
      dominance: 0.7,
      restraint: 0.4
    });
  });

  it("rejects a non-finite emotional delta", () => {
    expect(() =>
      applyEmotionalDelta(initial, {
        valence: Number.NaN,
        arousal: 0,
        trust: 0,
        dominance: 0,
        restraint: 0
      })
    ).toThrow(/EMOTIONAL_DELTA_NOT_FINITE/);
  });

  it("rejects a resulting state outside its legal range", () => {
    expect(() =>
      applyEmotionalDelta(
        initial,
        {
          valence: 0,
          arousal: 0.7,
          trust: 0,
          dominance: 0,
          restraint: 0
        },
        { majorTrigger: true, evidence: "A 收到了一条足以引发强烈兴奋的消息。" }
      )
    ).toThrow(/EMOTIONAL_STATE_OUT_OF_RANGE:arousal/);
  });
});
