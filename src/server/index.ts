import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { createDoubaoLiveSession } from "./doubao-live-session.js";
import { PrototypeApi } from "./prototype-api.js";
import {
  DEFAULT_VOICE_SELECTION,
  getVoicePreset,
  type VoicePresetId
} from "../domain/voice-settings.js";

if (existsSync(".env")) process.loadEnvFile(".env");

const apiKey = process.env.DOUBAO_API_KEY ?? "";
const arkApiKey = process.env.ARK_API_KEY ?? "";
const arkModel =
  process.env.ARK_MODEL ?? "doubao-seed-2-0-lite-260215";
const configuredVoiceSpeakers = new Map<VoicePresetId, string>([
  [
    DEFAULT_VOICE_SELECTION.voiceA,
    process.env.DOUBAO_TTS_SPEAKER_A ?? getVoicePreset(DEFAULT_VOICE_SELECTION.voiceA).speaker
  ],
  [
    DEFAULT_VOICE_SELECTION.voiceB,
    process.env.DOUBAO_TTS_SPEAKER_B ?? getVoicePreset(DEFAULT_VOICE_SELECTION.voiceB).speaker
  ]
]);
const api = new PrototypeApi({
  configuration: {
    ttsConfigured: apiKey.length > 0,
    dialogueConfigured: arkApiKey.length > 0
  },
  createSession: (selection) =>
    createDoubaoLiveSession({
      apiKey,
      arkApiKey,
      arkModel,
      selection,
      speakerA: resolveVoiceSpeaker(selection.voiceA),
      speakerB: resolveVoiceSpeaker(selection.voiceB)
    })
});

function resolveVoiceSpeaker(voice: VoicePresetId): string {
  return configuredVoiceSpeakers.get(voice) ?? getVoicePreset(voice).speaker;
}

const server = createServer(async (request, response) => {
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  try {
    const body = request.method === "POST" ? await readJson(request) : undefined;
    const result = await api.handle(
      request.method ?? "GET",
      new URL(request.url ?? "/", "http://127.0.0.1").pathname,
      body
    );
    response.statusCode = result.status;
    response.end(JSON.stringify(result.body));
  } catch (error) {
    response.statusCode = 502;
    response.end(
      JSON.stringify({
        error: "UPSTREAM_FAILURE",
        message: error instanceof Error ? error.message : "Unknown upstream failure"
      })
    );
  }
});

server.listen(8787, "127.0.0.1", () => {
  const ttsStatus = apiKey ? "TTS ready" : "missing DOUBAO_API_KEY";
  const dialogueStatus = arkApiKey ? "realtime dialogue ready" : "missing ARK_API_KEY";
  console.log(
    "Prototype API listening on http://127.0.0.1:8787 (" +
      ttsStatus +
      ", " +
      dialogueStatus +
      ")"
  );
});

async function readJson(request: import("node:http").IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += buffer.length;
    if (length > 16_384) throw new Error("REQUEST_BODY_TOO_LARGE");
    chunks.push(buffer);
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
