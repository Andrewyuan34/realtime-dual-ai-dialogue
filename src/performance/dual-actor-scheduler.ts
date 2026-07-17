import type {
  TtsSynthesisJob,
  TtsSynthesisResult
} from "../providers/doubao/tts-connection.js";

export interface ActorSynthesizer {
  synthesize(job: TtsSynthesisJob): Promise<TtsSynthesisResult>;
}

export type VisibleSpeaker = "A" | "B";

export class DualActorScheduler {
  private readonly tails: Record<VisibleSpeaker, Promise<void>> = {
    A: Promise.resolve(),
    B: Promise.resolve()
  };

  constructor(private readonly actors: Record<VisibleSpeaker, ActorSynthesizer>) {}

  enqueue(speaker: VisibleSpeaker, job: TtsSynthesisJob): Promise<TtsSynthesisResult> {
    const result = this.tails[speaker].then(() => this.actors[speaker].synthesize(job));
    this.tails[speaker] = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }
}
