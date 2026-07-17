import { describe, expect, it, vi } from "vitest";
import {
  retryPreparedPlayback,
  restartWithoutDelayingUserActivation
} from "../../src/web/retry-orchestration.js";

describe("restartWithoutDelayingUserActivation", () => {
  it("starts playback synchronously without waiting for provider refresh", async () => {
    let finishRefresh!: () => void;
    const refreshProvider = vi.fn(
      () => new Promise<void>((resolve) => { finishRefresh = resolve; })
    );
    const startPlayback = vi.fn(() => Promise.resolve());

    const retry = restartWithoutDelayingUserActivation(refreshProvider, startPlayback);

    expect(refreshProvider).toHaveBeenCalledOnce();
    expect(startPlayback).toHaveBeenCalledOnce();
    finishRefresh();
    await expect(retry).resolves.toBeUndefined();
  });

  it("reuses prepared audio on retry instead of destroying and recreating it", async () => {
    const resumePrepared = vi.fn(() => Promise.resolve());
    const refreshProvider = vi.fn(() => Promise.resolve());
    const restartPlayback = vi.fn(() => Promise.resolve());

    await retryPreparedPlayback({
      prepared: true,
      resumePrepared,
      refreshProvider,
      restartPlayback
    });

    expect(resumePrepared).toHaveBeenCalledOnce();
    expect(refreshProvider).not.toHaveBeenCalled();
    expect(restartPlayback).not.toHaveBeenCalled();
  });
});
