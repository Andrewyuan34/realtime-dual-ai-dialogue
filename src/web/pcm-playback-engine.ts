import type { TimelinePlan } from "../audio/timeline-planner.js";

interface AudioBufferLike {
  copyToChannel(data: Float32Array, channelNumber?: number): void;
}

interface AudioParamLike {
  setValueAtTime(value: number, startTime: number): void;
  linearRampToValueAtTime(value: number, endTime: number): void;
}

interface GainLike {
  gain: AudioParamLike;
  connect(destination: unknown): void;
}

interface BufferSourceLike {
  buffer: AudioBufferLike | null;
  connect(destination: unknown): void;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface PlaybackAudioContext {
  readonly currentTime: number;
  readonly destination: unknown;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
  createBufferSource(): BufferSourceLike;
  createGain(): GainLike;
}

export class PcmPlaybackEngine {
  constructor(
    private readonly context: PlaybackAudioContext,
    private readonly sampleRate = 24_000
  ) {}

  scheduleBatch(
    plan: TimelinePlan,
    pcmByEventId: ReadonlyMap<string, Uint8Array>,
    anchorTime = this.context.currentTime + 0.05
  ): number {
    for (const item of plan.items) {
      if (item.kind === "audio" && !pcmByEventId.has(item.eventId)) {
        throw new Error(`PCM_NOT_FOUND:${item.eventId}`);
      }
    }

    for (const item of plan.items) {
      if (item.kind !== "audio") continue;
      const pcm = pcmByEventId.get(item.eventId)!;
      const buffer = this.createAudioBuffer(pcm);
      const source = this.context.createBufferSource();
      const gain = this.context.createGain();
      const startTime = anchorTime + item.startMs / 1_000;
      const endTime = anchorTime + item.endMs / 1_000;
      source.buffer = buffer;
      source.connect(gain);
      gain.connect(this.context.destination);
      gain.gain.setValueAtTime(0, startTime);
      gain.gain.linearRampToValueAtTime(1, startTime + item.fadeInMs / 1_000);
      gain.gain.setValueAtTime(1, endTime - item.fadeOutMs / 1_000);
      gain.gain.linearRampToValueAtTime(0, endTime);
      source.start(startTime);
      source.stop(endTime);
    }

    return anchorTime + plan.totalDurationMs / 1_000;
  }

  private createAudioBuffer(pcm: Uint8Array): AudioBufferLike {
    if (pcm.byteLength % 2 !== 0) throw new Error("INVALID_PCM16_LENGTH");
    const samples = new Float32Array(pcm.byteLength / 2);
    const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    for (let index = 0; index < samples.length; index += 1) {
      samples[index] = view.getInt16(index * 2, true) / 32_768;
    }
    const buffer = this.context.createBuffer(1, samples.length, this.sampleRate);
    buffer.copyToChannel(samples, 0);
    return buffer;
  }
}
