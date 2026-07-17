export interface ResumableAudioContext {
  readonly destination: unknown;
  readonly sampleRate?: number;
  createBuffer(channels: number, length: number, sampleRate: number): unknown;
  createBufferSource(): {
    buffer: unknown;
    connect(destination: unknown): void;
    start(when?: number): void;
  };
  resume(): Promise<void>;
}

export interface AudioContextActivation<T extends ResumableAudioContext> {
  context: T;
  ready: Promise<void>;
}

export function beginAudioContextActivation<T extends ResumableAudioContext>(
  createContext: () => T
): AudioContextActivation<T> {
  const context = createContext();
  return { context, ready: activateAudioContext(context) };
}

export function activateAudioContext(
  context: ResumableAudioContext
): Promise<void> {
  const source = context.createBufferSource();
  source.buffer = context.createBuffer(1, 1, context.sampleRate ?? 24_000);
  source.connect(context.destination);
  source.start(0);
  return context.resume();
}
