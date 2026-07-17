import { describe, expect, it } from "vitest";
import {
  DualActorScheduler,
  type ActorSynthesizer
} from "../../src/performance/dual-actor-scheduler.js";
import type {
  TtsSynthesisJob,
  TtsSynthesisResult
} from "../../src/providers/doubao/tts-connection.js";

describe("DualActorScheduler", () => {
  it("runs A and B in parallel while keeping each actor strictly serial", async () => {
    const actorA = new ControlledActor();
    const actorB = new ControlledActor();
    const scheduler = new DualActorScheduler({ A: actorA, B: actorB });

    const a1 = scheduler.enqueue("A", job("a1"));
    const a2 = scheduler.enqueue("A", job("a2"));
    const b1 = scheduler.enqueue("B", job("b1"));
    await flushMicrotasks();

    expect(actorA.started).toEqual(["a1"]);
    expect(actorB.started).toEqual(["b1"]);

    actorB.finish("b1");
    actorA.finish("a1");
    await expect(b1).resolves.toEqual(expect.objectContaining({ eventId: "b1" }));
    await expect(a1).resolves.toEqual(expect.objectContaining({ eventId: "a1" }));
    await flushMicrotasks();

    expect(actorA.started).toEqual(["a1", "a2"]);
    actorA.finish("a2");
    await expect(a2).resolves.toEqual(expect.objectContaining({ eventId: "a2" }));
  });

  it("continues an actor queue after one synthesis job fails", async () => {
    const actorA = new ControlledActor();
    const scheduler = new DualActorScheduler({ A: actorA, B: new ControlledActor() });
    const failed = scheduler.enqueue("A", job("a1"));
    const next = scheduler.enqueue("A", job("a2"));
    await flushMicrotasks();

    actorA.fail("a1");
    await expect(failed).rejects.toThrow(/synthetic failure/);
    await flushMicrotasks();
    expect(actorA.started).toEqual(["a1", "a2"]);

    actorA.finish("a2");
    await expect(next).resolves.toEqual(expect.objectContaining({ eventId: "a2" }));
  });
});

class ControlledActor implements ActorSynthesizer {
  started: string[] = [];
  private pending = new Map<
    string,
    { resolve: (result: TtsSynthesisResult) => void; reject: (error: Error) => void }
  >();

  synthesize(job: TtsSynthesisJob): Promise<TtsSynthesisResult> {
    this.started.push(job.eventId);
    return new Promise((resolve, reject) => this.pending.set(job.eventId, { resolve, reject }));
  }

  finish(eventId: string): void {
    this.pending.get(eventId)?.resolve({
      eventId,
      sessionId: `session-${eventId}`,
      pcm: new Uint8Array([1])
    });
  }

  fail(eventId: string): void {
    this.pending.get(eventId)?.reject(new Error("synthetic failure"));
  }
}

function job(eventId: string): TtsSynthesisJob {
  return {
    eventId,
    text: eventId,
    contextTexts: [],
    speechRate: 0,
    loudnessRate: 0
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}
