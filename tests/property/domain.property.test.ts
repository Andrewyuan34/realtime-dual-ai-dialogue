import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyEmotionalDelta } from "../../src/domain/emotion-state.js";
import { parsePerformanceBatch } from "../../src/domain/performance-score.js";

describe("domain properties", () => {
  it("keeps every legal incremental emotional update inside the legal state ranges", () => {
    fc.assert(
      fc.property(
        fc.record({
          valence: fc.double({ min: -0.25, max: 0.25, noNaN: true }),
          arousal: fc.double({ min: -0.3, max: 0.3, noNaN: true }),
          trust: fc.double({ min: -0.15, max: 0.15, noNaN: true }),
          dominance: fc.double({ min: -0.25, max: 0.25, noNaN: true }),
          restraint: fc.double({ min: -0.3, max: 0.3, noNaN: true })
        }),
        (delta) => {
          const next = applyEmotionalDelta(
            {
              valence: 0,
              arousal: 0.5,
              trust: 0.5,
              dominance: 0.5,
              restraint: 0.5
            },
            delta
          );

          expect(next.valence).toBeGreaterThanOrEqual(-1);
          expect(next.valence).toBeLessThanOrEqual(1);
          for (const value of [
            next.arousal,
            next.trust,
            next.dominance,
            next.restraint
          ]) {
            expect(value).toBeGreaterThanOrEqual(0);
            expect(value).toBeLessThanOrEqual(1);
          }
        }
      ),
      { numRuns: 1_000 }
    );
  });

  it("rejects every generated speaker outside A and B", () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1 }).filter((speaker) => speaker !== "A" && speaker !== "B"),
        (speaker) => {
          const batch = {
            schemaVersion: "1.0",
            batchId: "batch-property",
            previousBatchId: null,
            beats: [
              {
                beatId: "beat-property",
                type: "exchange",
                events: [
                  {
                    kind: "speak",
                    eventId: "event-property",
                    speaker,
                    segments: [{ segmentId: "segment-property", text: "测试。" }],
                    primaryEmotion: "calm",
                    emotionIntensity: 0.2,
                    subtext: "属性测试",
                    pace: 0,
                    volume: 0,
                    pauseBeforeMs: 0,
                    overlapPreviousMs: 0,
                    resumable: false
                  }
                ]
              }
            ]
          };

          expect(() => parsePerformanceBatch(batch)).toThrow();
        }
      ),
      { numRuns: 1_000 }
    );
  });
});
