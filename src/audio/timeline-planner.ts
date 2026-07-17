export interface AudioSourceEvent {
  kind: "audio";
  eventId: string;
  parentEventId: string;
  segmentId: string;
  speaker: "A" | "B";
  text: string;
  behavior?: string;
  durationMs: number;
  pauseBeforeMs: number;
  overlapPreviousMs: number;
}

export interface SilenceSourceEvent {
  kind: "silence";
  eventId: string;
  durationMs: number;
  meaning: string;
}

export type TimelineSourceEvent = AudioSourceEvent | SilenceSourceEvent;

export interface PlannedAudioItem extends AudioSourceEvent {
  startMs: number;
  endMs: number;
  fadeInMs: number;
  fadeOutMs: number;
}

export interface PlannedSilenceItem {
  kind: "intentional_silence";
  eventId: string;
  startMs: number;
  endMs: number;
  durationMs: number;
  meaning: string;
}

export interface TimelinePlan {
  items: Array<PlannedAudioItem | PlannedSilenceItem>;
  totalDurationMs: number;
}

export interface SemanticCut {
  targetParentEventId: string;
  cutAfterSegmentId: string;
}

export function planTimeline(events: readonly TimelineSourceEvent[]): TimelinePlan {
  const items: TimelinePlan["items"] = [];
  let cursorMs = 0;
  let hasPreviousAudio = false;

  for (const event of events) {
    if (event.kind === "silence") {
      const startMs = cursorMs;
      const endMs = startMs + event.durationMs;
      items.push({
        kind: "intentional_silence",
        eventId: event.eventId,
        startMs,
        endMs,
        durationMs: event.durationMs,
        meaning: event.meaning
      });
      cursorMs = endMs;
      continue;
    }

    if (event.pauseBeforeMs > 0 && event.overlapPreviousMs > 0) {
      throw new Error(`AMBIGUOUS_TIMING_INTENT:${event.eventId}`);
    }
    if (!hasPreviousAudio && event.overlapPreviousMs > 0) {
      throw new Error(`OVERLAP_WITHOUT_PREVIOUS_AUDIO:${event.eventId}`);
    }
    if (event.durationMs <= 0) {
      throw new Error(`AUDIO_DURATION_OUT_OF_RANGE:${event.eventId}`);
    }

    const startMs = Math.max(
      0,
      cursorMs + Math.max(0, event.pauseBeforeMs) - Math.max(0, event.overlapPreviousMs)
    );
    const endMs = startMs + event.durationMs;
    const fadeMs = Math.min(10, event.durationMs / 2);
    items.push({
      ...event,
      startMs,
      endMs,
      fadeInMs: fadeMs,
      fadeOutMs: fadeMs
    });
    cursorMs = Math.max(cursorMs, endMs);
    hasPreviousAudio = true;
  }

  return { items, totalDurationMs: cursorMs };
}

export function projectAudibleContext(
  events: readonly TimelineSourceEvent[],
  cut?: SemanticCut
): Array<{ speaker: "A" | "B"; text: string }> {
  if (cut !== undefined) {
    const cutExists = events.some(
      (event) =>
        event.kind === "audio" &&
        event.parentEventId === cut.targetParentEventId &&
        event.segmentId === cut.cutAfterSegmentId
    );
    if (!cutExists) {
      throw new Error(`CUT_SEGMENT_NOT_FOUND:${cut.cutAfterSegmentId}`);
    }
  }

  let targetWasCut = false;
  const context: Array<{ speaker: "A" | "B"; text: string }> = [];
  for (const event of events) {
    if (event.kind === "silence") continue;

    if (cut !== undefined && event.parentEventId === cut.targetParentEventId) {
      if (targetWasCut) continue;
      context.push({ speaker: event.speaker, text: event.text });
      if (event.segmentId === cut.cutAfterSegmentId) targetWasCut = true;
      continue;
    }

    context.push({ speaker: event.speaker, text: event.text });
  }

  return context;
}
