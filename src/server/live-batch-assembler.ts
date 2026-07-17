import { planTimeline, type TimelineSourceEvent } from "../audio/timeline-planner.js";
import { compileSpeakEvent } from "../performance/compiler.js";
import type { DualActorScheduler } from "../performance/dual-actor-scheduler.js";
import type { TtsSynthesisJob } from "../providers/doubao/tts-connection.js";

export interface ScriptSpeakEvent {
  kind: "speak";
  eventId: string;
  speaker: "A" | "B";
  text: string;
  primaryEmotion: string;
  emotionIntensity: number;
  pace: number;
  volume: number;
  pauseBeforeMs: number;
  overlapPreviousMs: number;
  behavior: string;
}

export interface ScriptSilenceEvent {
  kind: "silence";
  eventId: string;
  durationMs: number;
  meaning: string;
}

export interface ScriptBatch {
  batchId: string;
  events: Array<ScriptSpeakEvent | ScriptSilenceEvent>;
}

export interface BatchSynthesizer {
  enqueue(
    speaker: "A" | "B",
    job: TtsSynthesisJob
  ): ReturnType<DualActorScheduler["enqueue"]>;
}

export interface LiveBatchAssemblyOptions {
  sectionId?: string;
  sectionIds?: Partial<Record<"A" | "B", string>>;
}

export async function assembleLiveBatch(
  script: ScriptBatch,
  synthesizer: BatchSynthesizer,
  options: LiveBatchAssemblyOptions = {}
) {
  const synthesis = new Map(
    script.events
      .filter((event): event is ScriptSpeakEvent => event.kind === "speak")
      .map((event) => {
        const compiled = compileSpeakEvent(event);
        const job: TtsSynthesisJob = {
          eventId: event.eventId,
          text: event.text,
          contextTexts: compiled.contextTexts,
          speechRate: compiled.speechRate,
          loudnessRate: compiled.loudnessRate,
          sectionId:
            options.sectionIds?.[event.speaker] ??
            options.sectionId ??
            script.batchId
        };
        return [
          event.eventId,
          {
            speaker: event.speaker,
            job,
            pending: synthesizer.enqueue(event.speaker, job)
          }
        ] as const;
      })
  );

  const results = new Map<string, Uint8Array>();
  await Promise.all(
    [...synthesis].map(async ([eventId, request]) => {
      let result = await request.pending;
      if (result.pcm.byteLength === 0) {
        result = await synthesizer.enqueue(request.speaker, request.job);
      }
      if (result.pcm.byteLength === 0) {
        const { sectionId: _sectionId, ...jobWithoutSection } = request.job;
        result = await synthesizer.enqueue(request.speaker, {
          ...jobWithoutSection,
          contextTexts: [],
          speechRate: 0,
          loudnessRate: 0
        });
      }
      if (result.pcm.byteLength === 0) {
        throw new Error(
          `EMPTY_TTS_AUDIO:${eventId}:${request.speaker}:${encodeURIComponent(request.job.text.slice(0, 40))}`
        );
      }
      if (result.pcm.byteLength % 2 !== 0) throw new Error(`INVALID_PCM16_AUDIO:${eventId}`);
      results.set(eventId, result.pcm);
    })
  );

  const events: TimelineSourceEvent[] = script.events.map((event) => {
    if (event.kind === "silence") return event;
    const pcm = results.get(event.eventId)!;
    return {
      kind: "audio",
      eventId: event.eventId,
      parentEventId: event.eventId,
      segmentId: `${event.eventId}-s1`,
      speaker: event.speaker,
      text: event.text,
      behavior: event.behavior,
      durationMs: (pcm.byteLength / 2 / 24_000) * 1_000,
      pauseBeforeMs: event.pauseBeforeMs,
      overlapPreviousMs: event.overlapPreviousMs
    };
  });

  return {
    batchId: script.batchId,
    plan: planTimeline(events),
    pcmByEventId: new Map(
      script.events
        .filter((event): event is ScriptSpeakEvent => event.kind === "speak")
        .map((event) => [event.eventId, results.get(event.eventId)!])
    )
  };
}
