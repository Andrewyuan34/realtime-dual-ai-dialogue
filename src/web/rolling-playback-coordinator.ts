import type { TimelinePlan } from "../audio/timeline-planner.js";

export interface PlaybackBatch {
  batchId: string;
  plan: TimelinePlan;
  pcmByEventId: ReadonlyMap<string, Uint8Array>;
}

export interface PlaybackBatchSource {
  next(): Promise<PlaybackBatch | null>;
}

export interface BatchPlaybackEngine {
  scheduleBatch(batch: PlaybackBatch, anchorTime: number): number;
}

export interface PlaybackClock {
  readonly currentTime: number;
}

export interface CoordinatorSnapshot {
  bufferSeconds: number;
  scheduledUntil: number;
  batchesScheduled: number;
  stopped: boolean;
}

export interface RollingPlaybackCoordinatorOptions {
  clock: PlaybackClock;
  source: PlaybackBatchSource;
  engine: BatchPlaybackEngine;
  startupSeconds?: number;
  targetSeconds?: number;
  onReady?: (snapshot: CoordinatorSnapshot) => void;
  onBatch?: (batch: PlaybackBatch, anchorTime: number) => void;
  onUnderrun?: () => void;
}

export class RollingPlaybackCoordinator {
  private readonly startupSeconds: number;
  private readonly targetSeconds: number;
  private scheduledUntil = 0;
  private batchesScheduled = 0;
  private ready = false;
  private stopped = false;
  private exhausted = false;
  private underrunReported = false;
  private refillPromise: Promise<void> | undefined;
  private pendingStartup: PlaybackBatch[] = [];
  private pendingStartupSeconds = 0;

  constructor(private readonly options: RollingPlaybackCoordinatorOptions) {
    this.startupSeconds = options.startupSeconds ?? 8;
    this.targetSeconds = options.targetSeconds ?? 30;
  }

  refill(): Promise<void> {
    if (this.stopped || this.exhausted) return Promise.resolve();
    if (this.refillPromise !== undefined) return this.refillPromise;
    this.refillPromise = this.performRefill().finally(() => {
      this.refillPromise = undefined;
    });
    return this.refillPromise;
  }

  stop(): void {
    this.stopped = true;
  }

  checkHealth(): void {
    if (
      this.ready &&
      !this.stopped &&
      this.getBufferSeconds() <= 0 &&
      !this.underrunReported
    ) {
      this.underrunReported = true;
      this.options.onUnderrun?.();
    }
  }

  getSnapshot(): CoordinatorSnapshot {
    return {
      bufferSeconds: this.getBufferSeconds(),
      scheduledUntil: this.scheduledUntil,
      batchesScheduled: this.batchesScheduled,
      stopped: this.stopped
    };
  }

  private async performRefill(): Promise<void> {
    if (!this.ready) {
      while (
        !this.stopped &&
        !this.exhausted &&
        this.pendingStartupSeconds < this.startupSeconds
      ) {
        const batch = await this.options.source.next();
        if (batch === null) {
          this.exhausted = true;
          return;
        }
        this.pendingStartup.push(batch);
        this.pendingStartupSeconds += batch.plan.totalDurationMs / 1_000;
      }
      if (this.pendingStartupSeconds < this.startupSeconds) return;
      for (const batch of this.pendingStartup) this.schedule(batch);
      this.pendingStartup = [];
      this.pendingStartupSeconds = 0;
      this.ready = true;
      const snapshot = this.getSnapshot();
      this.options.onReady?.({
        ...snapshot,
        bufferSeconds: Math.floor(snapshot.bufferSeconds)
      });
      return;
    }

    if (this.getBufferSeconds() >= this.targetSeconds) return;
    if (!this.stopped && !this.exhausted) {
      const batch = await this.options.source.next();
      if (batch === null) {
        this.exhausted = true;
        return;
      }
      this.schedule(batch);
    }
  }

  private schedule(batch: PlaybackBatch): void {
    const anchorTime =
      this.batchesScheduled === 0
        ? this.options.clock.currentTime + 0.15
        : Math.max(this.scheduledUntil, this.options.clock.currentTime + 0.15);
    this.scheduledUntil = this.options.engine.scheduleBatch(batch, anchorTime);
    this.batchesScheduled += 1;
    this.options.onBatch?.(batch, anchorTime);
  }

  private getBufferSeconds(): number {
    return Math.max(0, this.scheduledUntil - this.options.clock.currentTime);
  }
}
