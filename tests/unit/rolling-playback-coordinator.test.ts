import { describe, expect, it, vi } from "vitest";
import {
  RollingPlaybackCoordinator,
  type PlaybackBatch
} from "../../src/web/rolling-playback-coordinator.js";

describe("RollingPlaybackCoordinator", () => {
  it("starts only after 8 seconds and keeps scheduling batches in source order", async () => {
    const clock = { currentTime: 10 };
    const source = new FakeSource([batch("b1", 5_000), batch("b2", 6_000), batch("b3", 20_000)]);
    const engine = new FakeEngine();
    const ready = vi.fn();
    const coordinator = new RollingPlaybackCoordinator({ clock, source, engine, onReady: ready });

    await coordinator.refill();

    expect(engine.anchors).toEqual([10.15, 15.15]);
    expect(ready).toHaveBeenCalledTimes(1);
    expect(ready).toHaveBeenCalledWith(expect.objectContaining({ bufferSeconds: 11 }));
    await coordinator.refill();
    expect(engine.anchors).toEqual([10.15, 15.15, 21.15]);
    expect(coordinator.getSnapshot().bufferSeconds).toBeCloseTo(31.15);
  });

  it("does not schedule any audio until pending inventory reaches startup waterline", async () => {
    const pending: Array<(value: PlaybackBatch) => void> = [];
    const source = {
      next: () => new Promise<PlaybackBatch>((resolve) => pending.push(resolve))
    };
    const engine = new FakeEngine();
    const coordinator = new RollingPlaybackCoordinator({
      clock: { currentTime: 3 },
      source,
      engine
    });

    const refill = coordinator.refill();
    pending.shift()!(batch("b1", 5_000));
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(engine.anchors).toEqual([]);
    pending.shift()!(batch("b2", 4_000));
    await refill;

    expect(engine.anchors).toEqual([3.15, 8.15]);
    expect(coordinator.getSnapshot().bufferSeconds).toBeCloseTo(9.15);
  });

  it("does not issue parallel refill requests and stops requesting after stop", async () => {
    let release!: (value: PlaybackBatch | null) => void;
    const source = {
      next: vi.fn(() => new Promise<PlaybackBatch | null>((resolve) => (release = resolve)))
    };
    const coordinator = new RollingPlaybackCoordinator({
      clock: { currentTime: 0 },
      source,
      engine: new FakeEngine()
    });

    const first = coordinator.refill();
    const second = coordinator.refill();
    expect(source.next).toHaveBeenCalledTimes(1);
    release(null);
    await Promise.all([first, second]);
    coordinator.stop();
    await coordinator.refill();
    expect(source.next).toHaveBeenCalledTimes(1);
  });

  it("classifies elapsed inventory as an underrun rather than intentional silence", async () => {
    const clock = { currentTime: 0 };
    const underrun = vi.fn();
    const coordinator = new RollingPlaybackCoordinator({
      clock,
      source: new FakeSource([batch("short", 9_000)]),
      engine: new FakeEngine(),
      onUnderrun: underrun
    });
    await coordinator.refill();
    clock.currentTime = 10;

    coordinator.checkHealth();

    expect(underrun).toHaveBeenCalledTimes(1);
  });
});

function batch(id: string, durationMs: number): PlaybackBatch {
  return {
    batchId: id,
    plan: { items: [], totalDurationMs: durationMs },
    pcmByEventId: new Map()
  };
}

class FakeSource {
  constructor(private readonly batches: PlaybackBatch[]) {}
  async next(): Promise<PlaybackBatch | null> {
    return this.batches.shift() ?? null;
  }
}

class FakeEngine {
  anchors: number[] = [];
  scheduleBatch(batch: PlaybackBatch, anchor: number): number {
    this.anchors.push(anchor);
    return anchor + batch.plan.totalDurationMs / 1_000;
  }
}
