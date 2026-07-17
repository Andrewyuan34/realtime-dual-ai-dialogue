import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { NodeWebSocketTransport } from "../../src/providers/doubao/node-websocket-transport.js";
import { DoubaoTtsConnection } from "../../src/providers/doubao/tts-connection.js";

const liveTest = process.env.RUN_DOUBAO_CONTRACT_TESTS === "1" ? it : it.skip;

liveTest(
  "streams emotionally instructed PCM from the real Doubao bidirectional TTS API",
  async () => {
    const apiKey = process.env.DOUBAO_API_KEY;
    if (apiKey === undefined || apiKey.length === 0) {
      throw new Error("DOUBAO_API_KEY is required when RUN_DOUBAO_CONTRACT_TESTS=1");
    }

    const transport = new NodeWebSocketTransport({
      url: "wss://openspeech.bytedance.com/api/v3/tts/bidirection",
      headers: {
        "X-Api-Key": apiKey,
        "X-Api-Resource-Id": "seed-tts-2.0",
        "X-Api-Connect-Id": randomUUID(),
        "X-Control-Require-Usage-Tokens-Return": "*"
      }
    });
    const actor = new DoubaoTtsConnection({
      transport,
      speaker:
        process.env.DOUBAO_TTS_SPEAKER_A ??
        "zh_female_gaolengyujie_uranus_bigtts",
      idFactory: randomUUID,
      textChunkCharacters: 12
    });

    try {
      await withTimeout(actor.connect(), 10_000, "Doubao connection timeout");
      const result = await withTimeout(
        actor.synthesize({
          eventId: "contract-emotion-1",
          text: "你终于来了。我还以为，你不会再回来了。",
          contextTexts: ["克制地松了一口气，尾句带一点不愿承认的委屈。"],
          speechRate: -5,
          loudnessRate: -4,
          sectionId: "contract-scene-1"
        }),
        20_000,
        "Doubao synthesis timeout"
      );

      expect(result.pcm.byteLength).toBeGreaterThan(1_000);
      expect(result.pcm.byteLength % 2).toBe(0);
      await withTimeout(actor.disconnect(), 10_000, "Doubao disconnect timeout");
    } finally {
      transport.close();
    }
  },
  45_000
);

function withTimeout<T>(promise: Promise<T>, milliseconds: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(message)), milliseconds);
    promise.then(
      (value) => {
        clearTimeout(timeout);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timeout);
        reject(error);
      }
    );
  });
}
