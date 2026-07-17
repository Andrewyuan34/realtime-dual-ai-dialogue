import { z } from "zod";

const segmentSchema = z.object({
  segmentId: z.string().min(1),
  text: z.string().trim().min(1)
});

const speakEventSchema = z.object({
  kind: z.literal("speak"),
  eventId: z.string().min(1),
  speaker: z.enum(["A", "B"]),
  segments: z.array(segmentSchema).min(1),
  primaryEmotion: z.string().min(1),
  emotionIntensity: z.number().min(0).max(1),
  subtext: z.string().min(1),
  pace: z.number().min(-30).max(35).default(0),
  volume: z.number().min(-20).max(25).default(0),
  pauseBeforeMs: z.number().int().min(0).default(0),
  overlapPreviousMs: z.number().int().min(0).default(0),
  interruptTargetEventId: z.string().min(1).optional(),
  resumable: z.boolean().default(false)
});

const silenceEventSchema = z.object({
  kind: z.literal("silence"),
  eventId: z.string().min(1),
  durationMs: z.number().int().min(0).max(4_000),
  meaning: z.string().trim().min(1).optional(),
  owner: z.enum(["A", "B", "BOTH"]),
  breakable: z.boolean()
});

const performanceEventSchema = z.discriminatedUnion("kind", [
  speakEventSchema,
  silenceEventSchema
]);

const beatSchema = z.object({
  beatId: z.string().min(1),
  type: z.enum([
    "exchange",
    "interruption",
    "backchannel",
    "silence",
    "reaction",
    "resume",
    "topic_shift"
  ]),
  events: z.array(performanceEventSchema).min(1)
});

const performanceBatchSchema = z.object({
  schemaVersion: z.literal("1.0"),
  batchId: z.string().min(1),
  previousBatchId: z.string().min(1).nullable(),
  beats: z.array(beatSchema).min(1)
});

export type PerformanceBatch = z.infer<typeof performanceBatchSchema>;

export function parsePerformanceBatch(input: unknown): PerformanceBatch {
  const batch = performanceBatchSchema.parse(input);
  const knownEventIds = new Set<string>();

  for (const beat of batch.beats) {
    for (const event of beat.events) {
      if (knownEventIds.has(event.eventId)) {
        throw new Error(`DUPLICATE_EVENT_ID:${event.eventId}`);
      }

      if (event.kind === "silence" && event.durationMs > 700 && !event.meaning) {
        throw new Error(`SILENCE_MEANING_REQUIRED:${event.eventId}`);
      }

      if (event.kind === "speak") {
        if (event.overlapPreviousMs > 350) {
          throw new Error(`OVERLAP_OUT_OF_RANGE:${event.eventId}`);
        }

        if (
          event.interruptTargetEventId !== undefined &&
          !knownEventIds.has(event.interruptTargetEventId)
        ) {
          throw new Error(`INTERRUPT_TARGET_NOT_FOUND:${event.interruptTargetEventId}`);
        }
      }

      knownEventIds.add(event.eventId);
    }
  }

  return batch;
}
