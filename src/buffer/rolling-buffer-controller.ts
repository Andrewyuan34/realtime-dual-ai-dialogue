export interface BufferSnapshot {
  playableSeconds: number;
  remainingBeats: number;
  bridgeAvailable: boolean;
}

export type BufferAction =
  | "START_PLAYBACK"
  | "REQUEST_NEXT_BATCH"
  | "ACTIVATE_BRIDGE";

const STARTUP_SECONDS = 8;
const LOW_WATERMARK_SECONDS = 18;
const DANGER_WATERMARK_SECONDS = 6;
const MAX_FUTURE_SECONDS = 60;

export class RollingBufferController {
  private playbackStarted = false;
  private batchInFlight = false;
  private bridgeActivated = false;

  observe(snapshot: BufferSnapshot): BufferAction[] {
    const actions: BufferAction[] = [];

    if (!this.playbackStarted && snapshot.playableSeconds >= STARTUP_SECONDS) {
      this.playbackStarted = true;
      actions.push("START_PLAYBACK");
    }

    const needsMoreContent =
      snapshot.playableSeconds < LOW_WATERMARK_SECONDS || snapshot.remainingBeats <= 2;
    if (
      needsMoreContent &&
      snapshot.playableSeconds < MAX_FUTURE_SECONDS &&
      !this.batchInFlight
    ) {
      this.batchInFlight = true;
      actions.push("REQUEST_NEXT_BATCH");
    }

    if (
      snapshot.playableSeconds < DANGER_WATERMARK_SECONDS &&
      snapshot.bridgeAvailable &&
      !this.bridgeActivated
    ) {
      this.bridgeActivated = true;
      actions.push("ACTIVATE_BRIDGE");
    }

    return actions;
  }

  batchCompleted(): void {
    this.batchInFlight = false;
    this.bridgeActivated = false;
  }
}
