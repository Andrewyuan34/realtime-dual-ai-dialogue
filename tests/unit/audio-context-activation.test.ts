import { describe, expect, it, vi } from "vitest";
import {
  activateAudioContext,
  beginAudioContextActivation
} from "../../src/web/audio-context-activation.js";

describe("beginAudioContextActivation", () => {
  it("primes a silent source before resuming inside the user gesture", async () => {
    const order: string[] = [];
    const source = {
      buffer: null as unknown,
      connect: vi.fn(() => order.push("connect")),
      start: vi.fn(() => order.push("start"))
    };
    const resume = vi.fn(() => {
      order.push("resume");
      return Promise.resolve();
    });

    const activation = beginAudioContextActivation(() => {
      order.push("create");
      return {
        destination: {},
        createBuffer: vi.fn(() => ({ silent: true })),
        createBufferSource: vi.fn(() => source),
        resume
      };
    });

    expect(order).toEqual(["create", "connect", "start", "resume"]);
    expect(source.buffer).toEqual({ silent: true });
    expect(resume).toHaveBeenCalledOnce();
    await expect(activation.ready).resolves.toBeUndefined();
  });

  it("surfaces a browser activation failure", async () => {
    const activation = beginAudioContextActivation(() => ({
      destination: {},
      createBuffer: () => ({}),
      createBufferSource: () => ({ buffer: null, connect: () => undefined, start: () => undefined }),
      resume: () => Promise.reject(new Error("AUTOPLAY_BLOCKED"))
    }));

    await expect(activation.ready).rejects.toThrow("AUTOPLAY_BLOCKED");
  });

  it("can unlock the same prepared context again on a later user gesture", async () => {
    const start = vi.fn();
    const resume = vi.fn(() => Promise.resolve());
    const context = {
      destination: {},
      createBuffer: () => ({}),
      createBufferSource: () => ({ buffer: null, connect: () => undefined, start }),
      resume
    };

    await activateAudioContext(context);
    await activateAudioContext(context);

    expect(start).toHaveBeenCalledTimes(2);
    expect(resume).toHaveBeenCalledTimes(2);
  });
});
