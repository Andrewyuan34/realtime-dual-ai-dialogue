import type {
  TtsSynthesisJob,
  TtsSynthesisResult
} from "../providers/doubao/tts-connection.js";

export interface RecoverableTtsConnection {
  connect(): Promise<void>;
  synthesize(job: TtsSynthesisJob): Promise<TtsSynthesisResult>;
  disconnect(): Promise<void>;
}

export interface TtsActorConnectionHandle {
  connection: RecoverableTtsConnection;
  transport: { close(): void };
}

export class RecoveringTtsActor {
  private handle: TtsActorConnectionHandle;

  constructor(private readonly factory: () => TtsActorConnectionHandle) {
    this.handle = factory();
  }

  connect(): Promise<void> {
    return this.handle.connection.connect();
  }

  async synthesize(job: TtsSynthesisJob): Promise<TtsSynthesisResult> {
    const first = await this.handle.connection.synthesize(job);
    if (first.pcm.byteLength > 0) return first;
    await this.replaceConnection();
    return this.handle.connection.synthesize(job);
  }

  disconnect(): Promise<void> {
    return this.handle.connection.disconnect();
  }

  close(): void {
    this.handle.transport.close();
  }

  private async replaceConnection(): Promise<void> {
    const previous = this.handle;
    try {
      await previous.connection.disconnect();
    } catch {
      // An empty provider result is already a degraded connection; replacement is authoritative.
    } finally {
      previous.transport.close();
    }
    this.handle = this.factory();
    await this.handle.connection.connect();
  }
}
