import { describe, expect, it } from "vitest";
import {
  assembleLiveBatch,
  type ScriptBatch
} from "../../src/server/live-batch-assembler.js";
import type {
  TtsSynthesisJob,
  TtsSynthesisResult
} from "../../src/providers/doubao/tts-connection.js";

describe("assembleLiveBatch", () => {
  it("starts both actors concurrently but commits audio in script order", async () => {
    const synthesizer = new ControlledSynthesizer();
    const script: ScriptBatch = {
      batchId: "batch-1",
      events: [
        speak("a1", "A", "你还是来了。", 0, 0),
        speak("b1", "B", "我答应过你。", 180, 0),
        speak("a2", "A", "你答应过很多事。", 0, 160)
      ]
    };

    const assembled = assembleLiveBatch(script, synthesizer);
    await Promise.resolve();
    expect(synthesizer.started).toEqual(["a1", "b1"]);

    synthesizer.resolve("b1", pcmForMilliseconds(1_400));
    synthesizer.resolve("a1", pcmForMilliseconds(2_000));
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(synthesizer.started).toEqual(["a1", "b1", "a2"]);
    synthesizer.resolve("a2", pcmForMilliseconds(1_800));

    const batch = await assembled;
    expect(batch.plan.items.map((item) => item.eventId)).toEqual(["a1", "b1", "a2"]);
    expect(batch.plan.items.map((item) => item.durationMs)).toEqual([2_000, 1_400, 1_800]);
    expect([...batch.pcmByEventId.keys()]).toEqual(["a1", "b1", "a2"]);
  });

  it("preserves meaningful silence without sending it to TTS", async () => {
    const synthesizer = new ImmediateSynthesizer();
    const batch = await assembleLiveBatch(
      {
        batchId: "batch-silence",
        events: [
          speak("a1", "A", "说点什么。", 0, 0),
          { kind: "silence", eventId: "s1", durationMs: 1_200, meaning: "等待坦白" },
          speak("b1", "B", "我不知道该从哪里开始。", 0, 0)
        ]
      },
      synthesizer
    );

    expect(synthesizer.jobs).toHaveLength(2);
    expect(batch.plan.items[1]).toMatchObject({
      kind: "intentional_silence",
      eventId: "s1",
      meaning: "等待坦白"
    });
  });

  it("rejects empty PCM so invalid provider output never reaches the browser", async () => {
    const synthesizer = new ImmediateSynthesizer(new Uint8Array());
    await expect(
      assembleLiveBatch(
        { batchId: "bad", events: [speak("a1", "A", "测试。", 0, 0)] },
        synthesizer
      )
    ).rejects.toThrow("EMPTY_TTS_AUDIO:a1");
    expect(synthesizer.jobs).toHaveLength(3);
  });

  it("retries one transient empty TTS result before exposing a provider failure", async () => {
    const synthesizer = new SequencedSynthesizer([
      new Uint8Array(),
      pcmForMilliseconds(900)
    ]);

    const assembled = await assembleLiveBatch(
      { batchId: "retry", events: [speak("a1", "A", "再说一次。", 0, 0)] },
      synthesizer
    );

    expect(synthesizer.jobs).toHaveLength(2);
    expect(assembled.pcmByEventId.get("a1")?.byteLength).toBe(
      pcmForMilliseconds(900).byteLength
    );
  });

  it("recovers a repeated empty provider result with one context-free neutral synthesis", async () => {
    const synthesizer = new SequencedSynthesizer([
      new Uint8Array(),
      new Uint8Array(),
      pcmForMilliseconds(700)
    ]);

    const assembled = await assembleLiveBatch(
      { batchId: "recover-empty", events: [speak("a1", "A", "还是这句话。", 0, 0)] },
      synthesizer,
      { sectionIds: { A: "actor-a-context", B: "actor-b-context" } }
    );

    expect(synthesizer.jobs).toHaveLength(3);
    expect(synthesizer.jobs[0]?.sectionId).toBe("actor-a-context");
    expect(synthesizer.jobs[1]?.sectionId).toBe("actor-a-context");
    expect(synthesizer.jobs[2]?.sectionId).toBeUndefined();
    expect(synthesizer.jobs[2]).toMatchObject({
      contextTexts: [],
      speechRate: 0,
      loudnessRate: 0
    });
    expect(assembled.pcmByEventId.get("a1")?.byteLength).toBe(
      pcmForMilliseconds(700).byteLength
    );
  });

  it("uses the caller's stable multi-turn section id instead of the changing playback batch id", async () => {
    const synthesizer = new ImmediateSynthesizer();

    await assembleLiveBatch(
      { batchId: "playback-part-3", events: [speak("a1", "A", "继续说。", 0, 0)] },
      synthesizer,
      { sectionId: "dialogue-session-stable" }
    );

    expect(synthesizer.jobs[0]?.sectionId).toBe("dialogue-session-stable");
  });

  it("routes each actor through its own stable section context", async () => {
    const synthesizer = new ImmediateSynthesizer();

    await assembleLiveBatch(
      {
        batchId: "dual-context",
        events: [speak("a1", "A", "A说。", 0, 0), speak("b1", "B", "B说。", 0, 0)]
      },
      synthesizer,
      { sectionIds: { A: "actor-a", B: "actor-b" } }
    );

    expect(synthesizer.jobs.map((job) => job.sectionId)).toEqual(["actor-a", "actor-b"]);
  });
});

function speak(
  eventId: string,
  speaker: "A" | "B",
  text: string,
  pauseBeforeMs: number,
  overlapPreviousMs: number
) {
  return {
    kind: "speak" as const,
    eventId,
    speaker,
    text,
    primaryEmotion: speaker === "A" ? "hurt" : "nervous",
    emotionIntensity: 0.65,
    pace: -5,
    volume: -3,
    pauseBeforeMs,
    overlapPreviousMs,
    behavior: "克制地试探"
  };
}

function pcmForMilliseconds(milliseconds: number): Uint8Array {
  return new Uint8Array(Math.round((milliseconds / 1_000) * 24_000 * 2));
}

class ControlledSynthesizer {
  started: string[] = [];
  private pending = new Map<
    string,
    (result: TtsSynthesisResult) => void
  >();
  private tails = { A: Promise.resolve(), B: Promise.resolve() };

  enqueue(speaker: "A" | "B", job: TtsSynthesisJob): Promise<TtsSynthesisResult> {
    const result = this.tails[speaker].then(
      () =>
        new Promise<TtsSynthesisResult>((resolve) => {
          this.started.push(job.eventId);
          this.pending.set(job.eventId, resolve);
        })
    );
    this.tails[speaker] = result.then(() => undefined);
    return result;
  }

  resolve(eventId: string, pcm: Uint8Array): void {
    this.pending.get(eventId)?.({ eventId, sessionId: eventId, pcm });
  }
}

class ImmediateSynthesizer {
  jobs: TtsSynthesisJob[] = [];
  constructor(private readonly pcm = pcmForMilliseconds(1_000)) {}
  async enqueue(_speaker: "A" | "B", job: TtsSynthesisJob): Promise<TtsSynthesisResult> {
    this.jobs.push(job);
    return { eventId: job.eventId, sessionId: job.eventId, pcm: this.pcm };
  }
}

class SequencedSynthesizer {
  jobs: TtsSynthesisJob[] = [];
  constructor(private readonly results: Uint8Array[]) {}
  async enqueue(_speaker: "A" | "B", job: TtsSynthesisJob): Promise<TtsSynthesisResult> {
    this.jobs.push(job);
    return {
      eventId: job.eventId,
      sessionId: job.eventId + "-" + this.jobs.length,
      pcm: this.results.shift() ?? new Uint8Array()
    };
  }
}
