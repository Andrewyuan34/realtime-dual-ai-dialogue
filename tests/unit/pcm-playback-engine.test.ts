import { describe, expect, it } from "vitest";
import { PcmPlaybackEngine } from "../../src/web/pcm-playback-engine.js";
import type { TimelinePlan } from "../../src/audio/timeline-planner.js";

describe("PcmPlaybackEngine", () => {
  it("uses the AudioContext clock to schedule overlap and fades", () => {
    const context = new FakeAudioContext();
    const engine = new PcmPlaybackEngine(context);
    const plan: TimelinePlan = {
      totalDurationMs: 1_800,
      items: [
        audioItem("a", "A", 0, 1_000),
        audioItem("b", "B", 800, 1_800)
      ]
    };

    const endTime = engine.scheduleBatch(
      plan,
      new Map([
        ["a", pcm16([0, 16_384, -16_384])],
        ["b", pcm16([32_767, -32_768])]
      ]),
      2
    );

    expect(context.sources.map((source) => source.startedAt)).toEqual([2, 2.8]);
    expect(context.sources.map((source) => source.stoppedAt)).toEqual([3, 3.8]);
    expect(context.gains[0]?.gain.events).toEqual([
      ["set", 0, 2],
      ["linear", 1, 2.01],
      ["set", 1, 2.99],
      ["linear", 0, 3]
    ]);
    expect(endTime).toBe(3.8);
  });

  it("converts little-endian signed PCM16 and ignores semantic silence items", () => {
    const context = new FakeAudioContext();
    const engine = new PcmPlaybackEngine(context);
    const plan: TimelinePlan = {
      totalDurationMs: 1_000,
      items: [
        {
          kind: "intentional_silence",
          eventId: "silence",
          startMs: 0,
          endMs: 500,
          durationMs: 500,
          meaning: "等对方回答"
        },
        audioItem("a", "A", 500, 1_000)
      ]
    };

    engine.scheduleBatch(plan, new Map([["a", pcm16([-32_768, 0, 32_767])]]), 1);

    expect(context.sources).toHaveLength(1);
    expect(context.buffers[0]?.channelData[0]).toBe(-1);
    expect(context.buffers[0]?.channelData[1]).toBe(0);
    expect(context.buffers[0]?.channelData[2]).toBeCloseTo(32_767 / 32_768);
  });

  it("fails before scheduling when audio for a planned line is missing", () => {
    const context = new FakeAudioContext();
    const engine = new PcmPlaybackEngine(context);
    const plan: TimelinePlan = {
      totalDurationMs: 500,
      items: [audioItem("missing", "A", 0, 500)]
    };

    expect(() => engine.scheduleBatch(plan, new Map(), 0)).toThrow(
      "PCM_NOT_FOUND:missing"
    );
    expect(context.sources).toHaveLength(0);
  });

  it("rejects malformed odd-length PCM16", () => {
    const context = new FakeAudioContext();
    const engine = new PcmPlaybackEngine(context);
    const plan: TimelinePlan = {
      totalDurationMs: 500,
      items: [audioItem("odd", "A", 0, 500)]
    };

    expect(() =>
      engine.scheduleBatch(plan, new Map([["odd", new Uint8Array([1])]]), 0)
    ).toThrow("INVALID_PCM16_LENGTH");
  });
});

function audioItem(eventId: string, speaker: "A" | "B", startMs: number, endMs: number) {
  return {
    kind: "audio" as const,
    eventId,
    parentEventId: eventId,
    segmentId: `${eventId}-segment`,
    speaker,
    text: eventId,
    durationMs: endMs - startMs,
    pauseBeforeMs: 0,
    overlapPreviousMs: 0,
    startMs,
    endMs,
    fadeInMs: 10,
    fadeOutMs: 10
  };
}

function pcm16(samples: number[]): Uint8Array {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  samples.forEach((sample, index) => view.setInt16(index * 2, sample, true));
  return bytes;
}

class FakeAudioContext {
  currentTime = 0;
  destination = {};
  buffers: FakeAudioBuffer[] = [];
  sources: FakeSource[] = [];
  gains: FakeGain[] = [];

  createBuffer(_channels: number, length: number, sampleRate: number): FakeAudioBuffer {
    const buffer = new FakeAudioBuffer(length, sampleRate);
    this.buffers.push(buffer);
    return buffer;
  }

  createBufferSource(): FakeSource {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }

  createGain(): FakeGain {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }
}

class FakeAudioBuffer {
  channelData: Float32Array;
  constructor(length: number, readonly sampleRate: number) {
    this.channelData = new Float32Array(length);
  }
  copyToChannel(data: Float32Array): void {
    this.channelData.set(data);
  }
}

class FakeSource {
  buffer: FakeAudioBuffer | null = null;
  startedAt = -1;
  stoppedAt = -1;
  connect(): void {}
  start(time: number): void {
    this.startedAt = time;
  }
  stop(time: number): void {
    this.stoppedAt = time;
  }
}

class FakeGain {
  gain = {
    events: [] as Array<[string, number, number]>,
    setValueAtTime: (value: number, time: number) => {
      this.gain.events.push(["set", value, time]);
    },
    linearRampToValueAtTime: (value: number, time: number) => {
      this.gain.events.push(["linear", value, time]);
    }
  };
  connect(): void {}
}
