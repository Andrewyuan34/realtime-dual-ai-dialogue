import { describe, expect, it, vi } from "vitest";
import { AudioClockEventQueue } from "../../src/web/audio-clock-event-queue.js";

describe("AudioClockEventQueue", () => {
  it("emits events only when the audio clock reaches them", () => {
    const clock = { currentTime: 2 };
    const emit = vi.fn();
    const queue = new AudioClockEventQueue(clock, emit);
    queue.enqueue([
      { at: 3, value: "first" },
      { at: 3.5, value: "second" }
    ]);

    queue.tick();
    clock.currentTime = 3.2;
    queue.tick();
    queue.tick();

    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith("first");
  });

  it("keeps events pending while a suspended audio clock does not advance", () => {
    const clock = { currentTime: 4 };
    const emit = vi.fn();
    const queue = new AudioClockEventQueue(clock, emit);
    queue.enqueue([{ at: 5, value: "after pause" }]);

    queue.tick();
    queue.tick();
    expect(emit).not.toHaveBeenCalled();
    clock.currentTime = 5;
    queue.tick();
    expect(emit).toHaveBeenCalledWith("after pause");
  });

  it("sorts cross-batch events and can clear all future UI work", () => {
    const clock = { currentTime: 10 };
    const emitted: string[] = [];
    const queue = new AudioClockEventQueue(clock, (value: string) => emitted.push(value));
    queue.enqueue([{ at: 9, value: "late-added" }]);
    queue.enqueue([{ at: 8, value: "earlier" }]);
    queue.tick();
    expect(emitted).toEqual(["earlier", "late-added"]);

    queue.enqueue([{ at: 11, value: "never" }]);
    queue.clear();
    clock.currentTime = 12;
    queue.tick();
    expect(emitted).toEqual(["earlier", "late-added"]);
  });
});
