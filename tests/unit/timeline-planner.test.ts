import { describe, expect, it } from "vitest";
import {
  planTimeline,
  projectAudibleContext,
  type TimelineSourceEvent
} from "../../src/audio/timeline-planner.js";

describe("planTimeline", () => {
  it("schedules ordinary turns sequentially with their planned pause", () => {
    const result = planTimeline([
      audio("a1", "A", 2_000),
      audio("b1", "B", 1_500, { pauseBeforeMs: 180 })
    ]);

    expect(result.items).toEqual([
      expect.objectContaining({ eventId: "a1", startMs: 0, endMs: 2_000 }),
      expect.objectContaining({ eventId: "b1", startMs: 2_180, endMs: 3_680 })
    ]);
    expect(result.totalDurationMs).toBe(3_680);
  });

  it("starts an interruption before the previous speaker ends", () => {
    const result = planTimeline([
      audio("a1", "A", 2_000),
      audio("b1", "B", 1_000, { overlapPreviousMs: 180 })
    ]);

    expect(result.items[1]).toEqual(
      expect.objectContaining({ eventId: "b1", startMs: 1_820, endMs: 2_820 })
    );
    expect(result.totalDurationMs).toBe(2_820);
  });

  it("records intentional silence as a semantic timeline item", () => {
    const result = planTimeline([
      audio("a1", "A", 1_000),
      {
        kind: "silence",
        eventId: "silence-1",
        durationMs: 1_300,
        meaning: "A 意识到自己说漏嘴"
      },
      audio("b1", "B", 900)
    ]);

    expect(result.items[1]).toEqual({
      kind: "intentional_silence",
      eventId: "silence-1",
      startMs: 1_000,
      endMs: 2_300,
      durationMs: 1_300,
      meaning: "A 意识到自己说漏嘴"
    });
    expect(result.items[2]).toEqual(
      expect.objectContaining({ eventId: "b1", startMs: 2_300, endMs: 3_200 })
    );
  });

  it("rejects simultaneous pause and overlap because the intent is ambiguous", () => {
    expect(() =>
      planTimeline([
        audio("a1", "A", 1_000),
        audio("b1", "B", 1_000, { pauseBeforeMs: 100, overlapPreviousMs: 100 })
      ])
    ).toThrow(/AMBIGUOUS_TIMING_INTENT/);
  });

  it("rejects overlap on the first audible event", () => {
    expect(() => planTimeline([audio("a1", "A", 1_000, { overlapPreviousMs: 100 })])).toThrow(
      /OVERLAP_WITHOUT_PREVIOUS_AUDIO/
    );
  });

  it("applies safe fades without exceeding half of a short clip", () => {
    const result = planTimeline([audio("a1", "A", 12)]);

    expect(result.items[0]).toEqual(
      expect.objectContaining({ fadeInMs: 6, fadeOutMs: 6 })
    );
  });

  it("rejects zero-length audio before it reaches the player", () => {
    expect(() => planTimeline([audio("a1", "A", 0)])).toThrow(
      /AUDIO_DURATION_OUT_OF_RANGE/
    );
  });
});

describe("projectAudibleContext", () => {
  it("omits intentional silence from the spoken context", () => {
    expect(
      projectAudibleContext([
        audio("a1", "A", 500, { text: "我想想。" }),
        {
          kind: "silence",
          eventId: "silence-1",
          durationMs: 800,
          meaning: "A 思考"
        }
      ])
    ).toEqual([{ speaker: "A", text: "我想想。" }]);
  });

  it("excludes segments after a semantic cut from the next director context", () => {
    const events: TimelineSourceEvent[] = [
      audio("a1-s1", "A", 800, { parentEventId: "a1", segmentId: "a1-s1", text: "我从没打开过它，" }),
      audio("a1-s2", "A", 900, {
        parentEventId: "a1",
        segmentId: "a1-s2",
        text: "至少在你回来之前没有。"
      }),
      audio("b1", "B", 700, { text: "你刚才停顿了。" })
    ];

    expect(
      projectAudibleContext(events, {
        targetParentEventId: "a1",
        cutAfterSegmentId: "a1-s1"
      })
    ).toEqual([
      { speaker: "A", text: "我从没打开过它，" },
      { speaker: "B", text: "你刚才停顿了。" }
    ]);
  });

  it("rejects a cut that does not reference a segment in the target event", () => {
    expect(() =>
      projectAudibleContext(
        [audio("a1-s1", "A", 800, { parentEventId: "a1", segmentId: "a1-s1" })],
        { targetParentEventId: "a1", cutAfterSegmentId: "missing" }
      )
    ).toThrow(/CUT_SEGMENT_NOT_FOUND/);
  });
});

function audio(
  eventId: string,
  speaker: "A" | "B",
  durationMs: number,
  overrides: Partial<Extract<TimelineSourceEvent, { kind: "audio" }>> = {}
): Extract<TimelineSourceEvent, { kind: "audio" }> {
  return {
    kind: "audio",
    eventId,
    parentEventId: eventId,
    segmentId: eventId,
    speaker,
    text: eventId,
    durationMs,
    pauseBeforeMs: 0,
    overlapPreviousMs: 0,
    ...overrides
  };
}
