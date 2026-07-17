import { z } from "zod";
import {
  getDialogueMode,
  type DialogueSelection
} from "../domain/dialogue-settings.js";
import type { ScriptBatch, ScriptSpeakEvent } from "./live-batch-assembler.js";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface DialogueCompletionClient {
  complete(messages: ChatMessage[]): Promise<string>;
  stream?(messages: ChatMessage[]): AsyncIterable<string>;
}

export interface DialogueHistoryLine {
  speaker: "A" | "B";
  text: string;
  primaryEmotion: string;
}

export interface DialogueGenerationContext {
  batchIndex: number;
  selection: DialogueSelection;
  history: DialogueHistoryLine[];
  unresolvedTension: string;
}

export interface DialogueGenerationResult {
  batch: ScriptBatch;
  unresolvedTension: string;
  relationshipShift: string;
}

export interface DialogueBatchGenerator {
  generate(context: DialogueGenerationContext): Promise<DialogueGenerationResult>;
}

export interface DialogueStreamSummary {
  unresolvedTension: string;
  relationshipShift: string;
}

export interface DialogueExchangeGenerator {
  streamExchanges(
    context: DialogueGenerationContext
  ): AsyncGenerator<ScriptBatch, DialogueStreamSummary, void>;
}

const EMOTION_BY_CODE = [
  "calm",
  "curious",
  "happy",
  "nervous",
  "impatient",
  "hurt",
  "sad",
  "angry",
  "suppressed_anger",
  "sarcastic",
  "disgusted",
  "serious",
  "surprised"
] as const;

const emotionSchema = z.enum(EMOTION_BY_CODE);

const numericInputSchema = z.union([
  z.number().finite(),
  z.string().trim().regex(/^-?\d+(?:\.\d+)?$/).transform(Number)
]);

function boundedInteger(minimum: number, maximum: number, fallback: number) {
  return numericInputSchema.default(fallback).transform((value) =>
    Math.min(maximum, Math.max(minimum, Math.round(value)))
  );
}

const streamEmotionSchema = z.union([
  numericInputSchema,
  emotionSchema.transform((emotion) => EMOTION_BY_CODE.indexOf(emotion))
]).default(0).transform((value) =>
  Math.min(EMOTION_BY_CODE.length - 1, Math.max(0, Math.round(value)))
);

const compactTurnSchema = z.tuple([
  z.enum(["A", "B"]),
  z.string().trim().min(1).max(60),
  z.number().int().min(0).max(EMOTION_BY_CODE.length - 1),
  z.number().int().min(20).max(100),
  z.number().int().min(-20).max(20),
  z.number().int().min(-20).max(10),
  z.number().int().min(0).max(2_000),
  z.number().int().min(0).max(350),
  z.string().trim().min(1).max(36),
  z.number().int().min(0).max(2_000),
  z.string().trim().max(50)
]);

const streamObjectTurnSchema = z.object({
  speaker: z.enum(["A", "B"]),
  text: z.string().trim().transform(
    (value) => Array.from(value).slice(0, 120).join("")
  ),
  emotion: streamEmotionSchema,
  intensity: boundedInteger(20, 100, 50),
  pace: boundedInteger(-20, 20, 0),
  volume: boundedInteger(-20, 10, 0),
  pause: boundedInteger(0, 2_000, 0),
  overlap: boundedInteger(0, 350, 0),
  behavior: z.string().trim().min(1).default("观察对方的反应").transform(
    (value) => Array.from(value).slice(0, 36).join("")
  ),
  silence: boundedInteger(0, 2_000, 0),
  meaning: z.string().trim().default("").transform(
    (value) => Array.from(value).slice(0, 50).join("")
  )
}).strict();

const completionSchema = z.object({
  t: z.array(compactTurnSchema).length(8),
  u: z.string().trim().min(1).max(80),
  r: z.string().trim().min(1).max(80)
}).strict();

const streamSummarySchema = z.object({
  u: z.string().trim().min(1).max(80),
  r: z.string().trim().min(1).max(80)
}).strict();

interface GeneratedTurn {
  speaker: "A" | "B";
  text: string;
  primaryEmotion: z.infer<typeof emotionSchema>;
  emotionIntensity: number;
  pace: number;
  volume: number;
  pauseBeforeMs: number;
  overlapPreviousMs: number;
  behavior: string;
  silenceAfterMs: number;
  silenceMeaning: string;
}

export class DynamicDialogueGenerator
  implements DialogueBatchGenerator, DialogueExchangeGenerator
{
  constructor(private readonly client: DialogueCompletionClient) {}

  async generate(context: DialogueGenerationContext): Promise<DialogueGenerationResult> {
    const content = await this.client.complete(buildMessages(context));
    const raw = parseJson(content);
    const parsed = completionSchema.safeParse(raw);
    if (!parsed.success) throw new Error("AI_DIALOGUE_INVALID_SCHEMA");
    const turns = parsed.data.t.map(expandTurn);
    validateTurns(turns);

    const batchId =
      "ai-" +
      context.selection.mode +
      "-" +
      context.selection.intensity +
      "-" +
      String(context.batchIndex + 1).padStart(3, "0");

    return {
      batch: {
        batchId,
        events: createEvents(batchId, turns)
      },
      unresolvedTension: parsed.data.u,
      relationshipShift: parsed.data.r
    };
  }

  async *streamExchanges(
    context: DialogueGenerationContext
  ): AsyncGenerator<ScriptBatch, DialogueStreamSummary, void> {
    if (this.client.stream === undefined) {
      throw new Error("AI_DIALOGUE_STREAMING_UNAVAILABLE");
    }

    const baseBatchId =
      "ai-" +
      context.selection.mode +
      "-" +
      context.selection.intensity +
      "-" +
      String(context.batchIndex + 1).padStart(3, "0");
    const turns: GeneratedTurn[] = [];
    let summary: z.infer<typeof streamSummarySchema> | undefined;
    let contentBuffer = "";

    for await (const delta of this.client.stream(buildMessages(context, true))) {
      contentBuffer += delta;
      let newlineIndex = contentBuffer.indexOf("\n");
      while (newlineIndex >= 0) {
        const line = contentBuffer.slice(0, newlineIndex);
        contentBuffer = contentBuffer.slice(newlineIndex + 1);
        const record = parseStreamRecord(line, turns.length);
        if (record !== undefined) {
          if ("speaker" in record) {
            normalizeStreamTurnMetadata(record, turns.length, turns.at(-1));
            validateTurnAt(record, turns.length, turns.at(-1));
            turns.push(record);
            if (turns.length % 2 === 0) {
              const partNumber = turns.length / 2;
              const batchId = baseBatchId + "-part-" + partNumber;
              yield {
                batchId,
                events: createEvents(batchId, turns.slice(-2), true)
              };
            }
          } else {
            if (summary !== undefined) throw new Error("AI_DIALOGUE_INVALID_SCHEMA");
            summary = record;
          }
        }
        newlineIndex = contentBuffer.indexOf("\n");
      }
    }

    if (contentBuffer.trim().length > 0) {
      const record = parseStreamRecord(contentBuffer, turns.length);
      if (record !== undefined) {
        if ("speaker" in record) {
          normalizeStreamTurnMetadata(record, turns.length, turns.at(-1));
          validateTurnAt(record, turns.length, turns.at(-1));
          turns.push(record);
          if (turns.length % 2 === 0) {
            const partNumber = turns.length / 2;
            const batchId = baseBatchId + "-part-" + partNumber;
            yield {
              batchId,
              events: createEvents(batchId, turns.slice(-2), true)
            };
          }
        } else {
          summary = record;
        }
      }
    }

    if (turns.length !== 8 || summary === undefined) {
      throw new Error("AI_DIALOGUE_INVALID_SCHEMA");
    }
    validateOrganicTiming(turns);
    return {
      unresolvedTension: summary.u,
      relationshipShift: summary.r
    };
  }
}

function buildMessages(
  context: DialogueGenerationContext,
  streaming = false
): ChatMessage[] {
  const mode = getDialogueMode(context.selection.mode);
  const input = {
    batchIndex: context.batchIndex,
    mode: context.selection.mode,
    intensity: context.selection.intensity,
    scene: mode.premise,
    characterA: {
      name: "林默",
      personality: "观察敏锐，习惯压住情绪，越受伤越显得平静",
      currentMotive: mode.motiveA
    },
    characterB: {
      name: "周屿",
      personality: "擅长回避正面回答，嘴硬，但会在细节里暴露在意",
      currentMotive: mode.motiveB
    },
    unresolvedTension: context.unresolvedTension || "这是第一批，建立当下尚未解决的张力",
    audibleHistory: context.history
  };

  return [
    {
      role: "system",
      content: [
        "你是实时双人戏剧导演。每次只续写接下来4个来回，也就是严格8句可直接说出口的中文对白。",
        "对白必须承接 audibleHistory，禁止复述、重启场景、总结剧情或写旁白。",
        "说话人严格按 A,B,A,B,A,B,A,B 交替。插话用 overlap 表达，不增加句子。",
        "情绪连续变化；behavior 用6到18字写表演意图；text 不能含舞台说明或 overlap/pause/silence 等控制词。",
        "至少一次有意义的停顿、抢话或沉默。pause 和 overlap 不能同时大于0。",
        "silence 大于0时必须填写 meaning，下一句不得重叠沉默。",
        "克制时以停顿和低音量为主；明显时可自然抢话；失控时提高语速和抢话概率，但仍像真人而不是喊口号。",
        "每句数组固定11位：[speaker,text,emotion,intensity,pace,volume,pause,overlap,behavior,silence,meaning]。",
        "emotion必须是0到12整数，依次代表 calm, curious, happy, nervous, impatient, hurt, sad, angry, suppressed_anger, sarcastic, disgusted, serious, surprised。",
        "intensity为20到100整数；pace为-20到20；volume为-20到10；pause/silence为0到2000；overlap为0到350。",
        ...(streaming
          ? [
              "严格输出9行NDJSON，不要外层数组、Markdown或解释；每完成一行立刻换行。",
              "前8行各是一个JSON对象，字段只能是 speaker,text,emotion,intensity,pace,volume,pause,overlap,behavior,silence,meaning；第9行只能是包含u和r的JSON对象。"
            ]
          : [
              "只输出紧凑合法JSON，不要Markdown或解释。顶层只能有 t、u、r；t是8行，u是未解张力，r是关系变化。"
            ])
      ].join("\n")
    },
    {
      role: "user",
      content: JSON.stringify(input)
    }
  ];
}

function parseJson(content: string): unknown {
  const trimmed = content.trim();
  const unfenced = trimmed
    .replace(/^\x60\x60\x60(?:json)?\s*/i, "")
    .replace(/\s*\x60\x60\x60$/, "");
  try {
    return JSON.parse(unfenced);
  } catch {
    throw new Error("AI_DIALOGUE_INVALID_JSON");
  }
}

function expandTurn(turn: z.infer<typeof compactTurnSchema>): GeneratedTurn {
  return {
    speaker: turn[0],
    text: cleanSpokenText(turn[1]),
    primaryEmotion: EMOTION_BY_CODE[turn[2]]!,
    emotionIntensity: turn[3] / 100,
    pace: turn[4],
    volume: turn[5],
    pauseBeforeMs: turn[6],
    overlapPreviousMs: turn[7],
    behavior: turn[8],
    silenceAfterMs: turn[9],
    silenceMeaning: turn[10]
  };
}

function expandStreamObjectTurn(
  turn: z.infer<typeof streamObjectTurnSchema>
): GeneratedTurn {
  return {
    speaker: turn.speaker,
    text: cleanSpokenText(turn.text, true),
    primaryEmotion: EMOTION_BY_CODE[turn.emotion]!,
    emotionIntensity: turn.intensity / 100,
    pace: turn.pace,
    volume: turn.volume,
    pauseBeforeMs: turn.pause,
    overlapPreviousMs: turn.overlap,
    behavior: turn.behavior,
    silenceAfterMs: turn.silence,
    silenceMeaning: turn.meaning
  };
}

function cleanSpokenText(text: string, allowEmpty = false): string {
  const cleaned = text
    .replace(/^(?:<)?(?:overlap|pause|silence)(?:>)?[\s:：-]*/i, "")
    .trim();
  if (cleaned.length === 0 && !allowEmpty) {
    throw new Error("AI_DIALOGUE_CONTROL_TEXT_LEAK");
  }
  return cleaned;
}

function parseStreamRecord(
  line: string,
  turnIndex: number
): GeneratedTurn | z.infer<typeof streamSummarySchema> | undefined {
  const trimmed = line.trim();
  if (
    trimmed.length === 0 ||
    /^\x60\x60\x60(?:(?:jsonl?)|ndjson)?$/i.test(trimmed)
  ) {
    return undefined;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(trimmed);
  } catch {
    throw new Error("AI_DIALOGUE_INVALID_JSON");
  }
  if (turnIndex < 8) {
    const parsedTurn = compactTurnSchema.safeParse(raw);
    if (parsedTurn.success) return expandTurn(parsedTurn.data);
    const parsedObjectTurn = streamObjectTurnSchema.safeParse(raw);
    if (parsedObjectTurn.success) {
      return expandStreamObjectTurn(parsedObjectTurn.data);
    }
    throw new Error(
      "AI_DIALOGUE_INVALID_SCHEMA:" + describeZodIssues(parsedObjectTurn.error)
    );
  }
  const parsedSummary = streamSummarySchema.safeParse(raw);
  if (!parsedSummary.success) throw new Error("AI_DIALOGUE_INVALID_SCHEMA");
  return parsedSummary.data;
}

function describeZodIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "root"}-${issue.code}`)
    .join(",");
}

function validateTurns(turns: GeneratedTurn[]): void {
  for (let index = 0; index < turns.length; index += 1) {
    validateTurnAt(turns[index]!, index, turns[index - 1]);
  }
  validateOrganicTiming(turns);
}

function normalizeStreamTurnMetadata(
  turn: GeneratedTurn,
  index: number,
  previous: GeneratedTurn | undefined
): void {
  if (index % 2 === 0 || previous?.silenceAfterMs) {
    turn.overlapPreviousMs = 0;
  }
  if (turn.overlapPreviousMs > 0 && turn.pauseBeforeMs > 0) {
    turn.pauseBeforeMs = 0;
  }
  if (turn.silenceAfterMs > 0 && turn.silenceMeaning.length === 0) {
    turn.silenceMeaning = "等待对方回应";
  }
}

function validateTurnAt(
  turn: GeneratedTurn,
  index: number,
  previous: GeneratedTurn | undefined
): void {
  const expectedSpeaker = index % 2 === 0 ? "A" : "B";
  if (turn.speaker !== expectedSpeaker) {
    throw new Error("AI_DIALOGUE_INVALID_SEQUENCE");
  }
  if (turn.pauseBeforeMs > 0 && turn.overlapPreviousMs > 0) {
    throw new Error("AI_DIALOGUE_INVALID_TIMING");
  }
  if (index === 0 && turn.overlapPreviousMs > 0) {
    throw new Error("AI_DIALOGUE_INVALID_TIMING");
  }
  if (previous !== undefined && previous.silenceAfterMs > 0 && turn.overlapPreviousMs > 0) {
    throw new Error("AI_DIALOGUE_INVALID_TIMING");
  }
  if (turn.silenceAfterMs > 0 && turn.silenceMeaning.length === 0) {
    throw new Error("AI_DIALOGUE_INVALID_TIMING");
  }
}

function validateOrganicTiming(turns: GeneratedTurn[]): void {
  const hasOrganicTiming = turns.some(
    (turn) =>
      turn.overlapPreviousMs > 0 ||
      turn.pauseBeforeMs >= 250 ||
      turn.silenceAfterMs >= 300
  );
  if (!hasOrganicTiming) throw new Error("AI_DIALOGUE_INVALID_TIMING");
}

function createEvents(
  batchId: string,
  turns: GeneratedTurn[],
  punctuationAsSilence = false
): ScriptBatch["events"] {
  const events: ScriptBatch["events"] = [];
  for (let index = 0; index < turns.length; index += 1) {
    const turn = turns[index]!;
    const eventId = batchId + "-t" + (index + 1);
    if (punctuationAsSilence && !/[\p{L}\p{N}]/u.test(turn.text)) {
      events.push({
        kind: "silence",
        eventId: eventId + "-silence",
        durationMs: Math.max(900, turn.pauseBeforeMs, turn.silenceAfterMs),
        meaning: turn.silenceMeaning || turn.behavior
      });
      continue;
    }
    const speak: ScriptSpeakEvent = {
      kind: "speak",
      eventId,
      speaker: turn.speaker,
      text: turn.text,
      primaryEmotion: turn.primaryEmotion,
      emotionIntensity: turn.emotionIntensity,
      pace: turn.pace,
      volume: turn.volume,
      pauseBeforeMs: turn.pauseBeforeMs,
      overlapPreviousMs: turn.overlapPreviousMs,
      behavior: turn.behavior
    };
    events.push(speak);
    if (turn.silenceAfterMs > 0) {
      events.push({
        kind: "silence",
        eventId: eventId + "-silence",
        durationMs: turn.silenceAfterMs,
        meaning: turn.silenceMeaning
      });
    }
  }
  return events;
}
