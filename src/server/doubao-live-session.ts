import { randomUUID } from "node:crypto";
import type { DialogueSelection } from "../domain/dialogue-settings.js";
import {
  DualActorScheduler,
  type ActorSynthesizer
} from "../performance/dual-actor-scheduler.js";
import { ArkDialogueClient } from "../providers/doubao/ark-dialogue-client.js";
import { NodeWebSocketTransport } from "../providers/doubao/node-websocket-transport.js";
import { DoubaoTtsConnection } from "../providers/doubao/tts-connection.js";
import {
  DynamicDialogueGenerator,
  type DialogueBatchGenerator,
  type DialogueExchangeGenerator
} from "./dynamic-dialogue-generator.js";
import {
  assembleLiveBatch,
  type ScriptBatch
} from "./live-batch-assembler.js";
import type { LiveSession } from "./prototype-api.js";
import { RollingDialogueDirector } from "./rolling-dialogue-director.js";
import { RecoveringTtsActor } from "./recovering-tts-actor.js";
import { splitIntoExchangeBatches } from "./script-batch-chunker.js";
import { StreamingDialogueDirector } from "./streaming-dialogue-director.js";

export interface DoubaoLiveSessionOptions {
  apiKey: string;
  arkApiKey: string;
  arkModel: string;
  speakerA: string;
  speakerB: string;
  selection: DialogueSelection;
}

export async function createDoubaoLiveSession(
  options: DoubaoLiveSessionOptions
): Promise<LiveSession> {
  const actors = {
    A: createRecoveringActor(options.apiKey, options.speakerA),
    B: createRecoveringActor(options.apiKey, options.speakerB)
  };
  try {
    await Promise.all([actors.A.connect(), actors.B.connect()]);
  } catch (error) {
    actors.A.close();
    actors.B.close();
    throw error;
  }
  const generator = new DynamicDialogueGenerator(
    new ArkDialogueClient({
      apiKey: options.arkApiKey,
      model: options.arkModel
    })
  );
  return new DoubaoLiveSession({
    actors,
    transports: actors,
    selection: options.selection,
    generator
  });
}

export interface LiveDialogueActor extends ActorSynthesizer {
  disconnect(): Promise<void>;
}

export interface ClosableTransport {
  close(): void;
}

export interface ConnectedDoubaoLiveSessionOptions {
  actors: Record<"A" | "B", LiveDialogueActor>;
  transports: Record<"A" | "B", ClosableTransport>;
  selection: DialogueSelection;
  generator: DialogueBatchGenerator & Partial<DialogueExchangeGenerator>;
}

export class DoubaoLiveSession implements LiveSession {
  private readonly scheduler: DualActorScheduler;
  private readonly director: RollingDialogueDirector;
  private readonly streamingDirector: StreamingDialogueDirector | undefined;
  private readonly sectionIds = {
    A: randomUUID(),
    B: randomUUID()
  };
  private pendingScripts: ScriptBatch[] = [];
  private closed = false;

  constructor(private readonly options: ConnectedDoubaoLiveSessionOptions) {
    this.scheduler = new DualActorScheduler(options.actors);
    this.director = new RollingDialogueDirector(
      options.generator,
      options.selection
    );
    this.streamingDirector = isExchangeGenerator(options.generator)
      ? new StreamingDialogueDirector(options.generator, options.selection)
      : undefined;
  }

  async nextBatch(): Promise<unknown> {
    if (this.closed) throw new Error("SESSION_CLOSED");
    const script =
      this.streamingDirector === undefined
        ? await this.nextNonStreamingScript()
        : await this.streamingDirector.next();
    const assembled = await assembleLiveBatch(script, this.scheduler, {
      sectionIds: this.sectionIds
    });
    return {
      batchId: assembled.batchId,
      plan: assembled.plan,
      audio: Object.fromEntries(
        [...assembled.pcmByEventId].map(([eventId, pcm]) => [
          eventId,
          Buffer.from(pcm).toString("base64")
        ])
      )
    };
  }

  private async nextNonStreamingScript(): Promise<ScriptBatch> {
    if (this.pendingScripts.length === 0) {
      this.pendingScripts = splitIntoExchangeBatches(await this.director.next());
    }
    return this.pendingScripts.shift()!;
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    try {
      await Promise.all([
        this.options.actors.A.disconnect(),
        this.options.actors.B.disconnect()
      ]);
    } finally {
      this.options.transports.A.close();
      this.options.transports.B.close();
    }
  }
}

function isExchangeGenerator(
  generator: DialogueBatchGenerator & Partial<DialogueExchangeGenerator>
): generator is DialogueBatchGenerator & DialogueExchangeGenerator {
  return typeof generator.streamExchanges === "function";
}

function createTransport(apiKey: string): NodeWebSocketTransport {
  return new NodeWebSocketTransport({
    url: "wss://openspeech.bytedance.com/api/v3/tts/bidirection",
    headers: {
      "X-Api-Key": apiKey,
      "X-Api-Resource-Id": "seed-tts-2.0",
      "X-Api-Connect-Id": randomUUID(),
      "X-Control-Require-Usage-Tokens-Return": "*"
    }
  });
}

function createRecoveringActor(apiKey: string, speaker: string): RecoveringTtsActor {
  return new RecoveringTtsActor(() => {
    const transport = createTransport(apiKey);
    return {
      transport,
      connection: new DoubaoTtsConnection({
        transport,
        speaker,
        idFactory: randomUUID,
        textChunkCharacters: 12
      })
    };
  });
}
