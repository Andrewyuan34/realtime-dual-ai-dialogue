import { describe, expect, it, vi } from "vitest";
import {
  DynamicDialogueGenerator,
  type ChatMessage,
  type DialogueCompletionClient
} from "../../src/server/dynamic-dialogue-generator.js";

describe("DynamicDialogueGenerator", () => {
  it("turns one model completion into four live exchanges with organic timing", async () => {
    const client = new FakeCompletionClient(validCompletion());
    const generator = new DynamicDialogueGenerator(client);

    const result = await generator.generate({
      batchIndex: 0,
      selection: { mode: "confrontation", intensity: "clear" },
      history: [],
      unresolvedTension: ""
    });

    expect(result.batch.batchId).toBe("ai-confrontation-clear-001");
    const speech = result.batch.events.filter((event) => event.kind === "speak");
    expect(speech).toHaveLength(8);
    expect(speech.map((event) => event.speaker)).toEqual([
      "A", "B", "A", "B", "A", "B", "A", "B"
    ]);
    expect(speech[1]).toMatchObject({
      text: "你先告诉我，你到底看见了多少。",
      primaryEmotion: "nervous",
      overlapPreviousMs: 180,
      pauseBeforeMs: 0
    });
    expect(result.batch.events.some((event) => event.kind === "silence")).toBe(true);
    expect(result.unresolvedTension).toBe("那封信是谁拿走的仍未说清");
    expect(result.relationshipShift).toBe("B开始从否认转向试探性坦白");
    expect(client.calls).toHaveLength(1);
  });

  it("sends the chosen state, character motives, prior audible lines, and live tension", async () => {
    const fence = "\x60\x60\x60";
    const client = new FakeCompletionClient(fence + "json\n" + validCompletion() + "\n" + fence);
    const generator = new DynamicDialogueGenerator(client);

    await generator.generate({
      batchIndex: 3,
      selection: { mode: "sarcasm", intensity: "unfiltered" },
      history: [
        { speaker: "A", text: "你倒是来得很准时。", primaryEmotion: "sarcastic" },
        { speaker: "B", text: "谢谢你的精准计时。", primaryEmotion: "suppressed_anger" }
      ],
      unresolvedTension: "B是否故意迟到仍未说破"
    });

    const request = client.calls[0]!;
    expect(request[0]).toMatchObject({ role: "system" });
    const userPrompt = request.find((message) => message.role === "user")?.content ?? "";
    expect(userPrompt).toContain('"mode":"sarcasm"');
    expect(userPrompt).toContain('"intensity":"unfiltered"');
    expect(userPrompt).toContain("用玩笑逼他承认真相");
    expect(userPrompt).toContain("你倒是来得很准时。");
    expect(userPrompt).toContain("B是否故意迟到仍未说破");
    expect(userPrompt).toContain('"batchIndex":3');
  });

  it("removes leaked performance-control labels from text before sending it to TTS", async () => {
    const generator = new DynamicDialogueGenerator(
      new FakeCompletionClient(validCompletion({ leakedControl: true }))
    );

    const result = await generator.generate({
      batchIndex: 0,
      selection: { mode: "flirt", intensity: "unfiltered" },
      history: [],
      unresolvedTension: ""
    });

    const speech = result.batch.events.filter((event) => event.kind === "speak");
    expect(speech[1]?.text).toBe("你先告诉我，你到底看见了多少。");
  });

  it("yields the first exchange before consuming the remaining model stream", async () => {
    const parsed = JSON.parse(validCompletion()) as {
      t: unknown[];
      u: string;
      r: string;
    };
    const firstDelta =
      "```jsonl\n" +
      JSON.stringify(asStreamObject(parsed.t[0] as unknown[])) +
      "\n" +
      JSON.stringify(asStreamObject(parsed.t[1] as unknown[])) +
      "\n";
    const remainingDelta =
      parsed.t.slice(2).map((turn) => JSON.stringify(turn)).join("\n") +
      "\n" +
      JSON.stringify({ u: parsed.u, r: parsed.r }) +
      "\n```\n";
    const client = new FakeStreamingCompletionClient([firstDelta, remainingDelta]);
    const generator = new DynamicDialogueGenerator(client);
    const stream = generator.streamExchanges({
      batchIndex: 0,
      selection: { mode: "argument", intensity: "clear" },
      history: [],
      unresolvedTension: ""
    });

    const first = await stream.next();
    expect(first.done).toBe(false);
    if (first.done) throw new Error("STREAM_ENDED_BEFORE_FIRST_EXCHANGE");
    expect(first.value).toMatchObject({ batchId: "ai-argument-clear-001-part-1" });
    expect(first.value.events.filter((event) => event.kind === "speak")).toHaveLength(2);
    expect(client.chunksPulled).toBe(1);
    expect(client.completeCalls).toBe(0);

    const second = await stream.next();
    const third = await stream.next();
    const fourth = await stream.next();
    if (second.done || third.done || fourth.done) {
      throw new Error("STREAM_ENDED_BEFORE_FOUR_EXCHANGES");
    }
    expect([second.value.batchId, third.value.batchId, fourth.value.batchId]).toEqual([
      "ai-argument-clear-001-part-2",
      "ai-argument-clear-001-part-3",
      "ai-argument-clear-001-part-4"
    ]);
    const completed = await stream.next();
    expect(completed).toEqual({
      done: true,
      value: {
        unresolvedTension: "那封信是谁拿走的仍未说清",
        relationshipShift: "B开始从否认转向试探性坦白"
      }
    });
  });

  it("normalizes omitted noncritical performance controls in a streamed turn", async () => {
    const parsed = JSON.parse(validCompletion()) as { t: unknown[][]; u: string; r: string };
    const records = parsed.t.map((turn) => asStreamObject(turn));
    delete (records[4] as Partial<ReturnType<typeof asStreamObject>>).pause;
    delete (records[4] as Partial<ReturnType<typeof asStreamObject>>).overlap;
    delete (records[4] as Partial<ReturnType<typeof asStreamObject>>).silence;
    delete (records[4] as Partial<ReturnType<typeof asStreamObject>>).meaning;
    delete (records[4] as Partial<ReturnType<typeof asStreamObject>>).emotion;
    delete (records[4] as Partial<ReturnType<typeof asStreamObject>>).intensity;
    delete (records[4] as Partial<ReturnType<typeof asStreamObject>>).pace;
    delete (records[4] as Partial<ReturnType<typeof asStreamObject>>).volume;
    delete (records[4] as Partial<ReturnType<typeof asStreamObject>>).behavior;
    const client = new FakeStreamingCompletionClient([
      records.map((record) => JSON.stringify(record)).join("\n") +
        "\n" +
        JSON.stringify({ u: parsed.u, r: parsed.r }) +
        "\n"
    ]);
    const stream = new DynamicDialogueGenerator(client).streamExchanges({
      batchIndex: 0,
      selection: { mode: "argument", intensity: "clear" },
      history: [],
      unresolvedTension: ""
    });

    await stream.next();
    await stream.next();
    const third = await stream.next();

    expect(third.done).toBe(false);
    if (third.done) throw new Error("STREAM_ENDED_BEFORE_THIRD_EXCHANGE");
    const firstTurn = third.value.events.find((event) => event.kind === "speak");
    expect(firstTurn).toMatchObject({
      primaryEmotion: "calm",
      emotionIntensity: 0.5,
      pace: 0,
      volume: 0,
      pauseBeforeMs: 0,
      overlapPreviousMs: 0,
      behavior: "观察对方的反应"
    });
    expect(third.value.events.some((event) => event.kind === "silence")).toBe(false);
  });

  it("clamps streamed performance controls that exceed the requested ranges", async () => {
    const parsed = JSON.parse(validCompletion()) as { t: unknown[][]; u: string; r: string };
    const records = parsed.t.map((turn) => asStreamObject(turn));
    Object.assign(records[4]!, {
      emotion: 99,
      intensity: 999,
      pace: -99,
      volume: 99,
      pause: 9999,
      overlap: -12,
      behavior: "这是一个远远超过动作说明长度限制但不应该因此中断整场实时对话的表演动作描述",
      silence: 9999,
      meaning: "等待回应"
    });
    const client = new FakeStreamingCompletionClient([
      records.map((record) => JSON.stringify(record)).join("\n") +
        "\n" +
        JSON.stringify({ u: parsed.u, r: parsed.r }) +
        "\n"
    ]);
    const stream = new DynamicDialogueGenerator(client).streamExchanges({
      batchIndex: 0,
      selection: { mode: "argument", intensity: "clear" },
      history: [],
      unresolvedTension: ""
    });

    await stream.next();
    await stream.next();
    const third = await stream.next();

    expect(third.done).toBe(false);
    if (third.done) throw new Error("STREAM_ENDED_BEFORE_THIRD_EXCHANGE");
    const firstTurn = third.value.events.find((event) => event.kind === "speak");
    expect(firstTurn).toMatchObject({
      primaryEmotion: "surprised",
      emotionIntensity: 1,
      pace: -20,
      volume: 10,
      pauseBeforeMs: 2_000,
      overlapPreviousMs: 0
    });
    expect(firstTurn?.behavior.length).toBeLessThanOrEqual(36);
    expect(third.value.events.find((event) => event.kind === "silence")).toMatchObject({
      durationMs: 2_000
    });
  });

  it("resolves contradictory streamed timing metadata without changing the dialogue", async () => {
    const parsed = JSON.parse(validCompletion()) as { t: unknown[][]; u: string; r: string };
    const records = parsed.t.map((turn) => asStreamObject(turn));
    Object.assign(records[0]!, { overlap: 180 });
    Object.assign(records[1]!, {
      pause: 300,
      overlap: 120,
      silence: 600,
      meaning: ""
    });
    Object.assign(records[2]!, { overlap: 160 });
    const client = new FakeStreamingCompletionClient([
      records.map((record) => JSON.stringify(record)).join("\n") +
        "\n" +
        JSON.stringify({ u: parsed.u, r: parsed.r }) +
        "\n"
    ]);
    const stream = new DynamicDialogueGenerator(client).streamExchanges({
      batchIndex: 0,
      selection: { mode: "argument", intensity: "clear" },
      history: [],
      unresolvedTension: ""
    });

    const first = await stream.next();
    const second = await stream.next();
    if (first.done || second.done) throw new Error("STREAM_ENDED_DURING_TIMING_NORMALIZATION");
    const firstSpeech = first.value.events.filter((event) => event.kind === "speak");
    const secondSpeech = second.value.events.filter((event) => event.kind === "speak");

    expect(firstSpeech[0]).toMatchObject({ overlapPreviousMs: 0 });
    expect(firstSpeech[1]).toMatchObject({ pauseBeforeMs: 0, overlapPreviousMs: 120 });
    expect(first.value.events.find((event) => event.kind === "silence")).toMatchObject({
      meaning: "等待对方回应"
    });
    expect(secondSpeech[0]).toMatchObject({ overlapPreviousMs: 0 });
  });

  it("drops an overlap on the first line of each independently scheduled exchange", async () => {
    const parsed = JSON.parse(validCompletion()) as { t: unknown[][]; u: string; r: string };
    const records = parsed.t.map((turn) => asStreamObject(turn));
    Object.assign(records[2]!, { overlap: 180 });
    const client = new FakeStreamingCompletionClient([
      records.map((record) => JSON.stringify(record)).join("\n") +
        "\n" +
        JSON.stringify({ u: parsed.u, r: parsed.r }) +
        "\n"
    ]);
    const stream = new DynamicDialogueGenerator(client).streamExchanges({
      batchIndex: 0,
      selection: { mode: "argument", intensity: "clear" },
      history: [],
      unresolvedTension: ""
    });

    await stream.next();
    const second = await stream.next();

    expect(second.done).toBe(false);
    if (second.done) throw new Error("STREAM_ENDED_BEFORE_SECOND_EXCHANGE");
    expect(second.value.events.find((event) => event.kind === "speak")).toMatchObject({
      overlapPreviousMs: 0
    });
  });

  it("turns empty streamed dialogue into intentional silence instead of TTS work", async () => {
    const parsed = JSON.parse(validCompletion()) as { t: unknown[][]; u: string; r: string };
    const records = parsed.t.map((turn) => asStreamObject(turn));
    Object.assign(records[1]!, { text: "", silence: 0, meaning: "" });
    const client = new FakeStreamingCompletionClient([
      records.map((record) => JSON.stringify(record)).join("\n") +
        "\n" +
        JSON.stringify({ u: parsed.u, r: parsed.r }) +
        "\n"
    ]);
    const stream = new DynamicDialogueGenerator(client).streamExchanges({
      batchIndex: 0,
      selection: { mode: "confrontation", intensity: "clear" },
      history: [],
      unresolvedTension: ""
    });

    const first = await stream.next();

    expect(first.done).toBe(false);
    if (first.done) throw new Error("STREAM_ENDED_BEFORE_PUNCTUATION_SILENCE");
    expect(first.value.events.filter((event) => event.kind === "speak")).toHaveLength(1);
    expect(first.value.events.find((event) => event.kind === "silence")).toMatchObject({
      durationMs: 900,
      meaning: "在防备里试探对方"
    });
  });

  it("accepts labeled emotions and numeric strings from a drifting live stream", async () => {
    const parsed = JSON.parse(validCompletion()) as { t: unknown[][]; u: string; r: string };
    const records = parsed.t.map((turn) => asStreamObject(turn));
    const longText = "这句话虽然超过了原先建议的长度但仍然是模型实时生成的有效对白不应该因为格式长度的轻微漂移让整场演出突然中断所以这里继续说完";
    Object.assign(records[6]!, {
      text: longText,
      emotion: "angry",
      intensity: "90",
      pace: "-8",
      volume: "3",
      pause: "320",
      overlap: "0",
      silence: "0",
      meaning: ""
    });
    const client = new FakeStreamingCompletionClient([
      records.map((record) => JSON.stringify(record)).join("\n") +
        "\n" +
        JSON.stringify({ u: parsed.u, r: parsed.r }) +
        "\n"
    ]);
    const stream = new DynamicDialogueGenerator(client).streamExchanges({
      batchIndex: 0,
      selection: { mode: "confrontation", intensity: "clear" },
      history: [],
      unresolvedTension: ""
    });

    await stream.next();
    await stream.next();
    await stream.next();
    const fourth = await stream.next();

    expect(fourth.done).toBe(false);
    if (fourth.done) throw new Error("STREAM_ENDED_BEFORE_DRIFTING_TURN");
    expect(fourth.value.events.find((event) => event.kind === "speak")).toMatchObject({
      text: longText,
      primaryEmotion: "angry",
      emotionIntensity: 0.9,
      pace: -8,
      volume: 3,
      pauseBeforeMs: 320
    });
  });

  it.each([
    ["invalid JSON", "not json", "AI_DIALOGUE_INVALID_JSON"],
    ["not eight turns", validCompletion({ turnCount: 7 }), "AI_DIALOGUE_INVALID_SCHEMA"],
    ["non-alternating speakers", validCompletion({ repeatedSpeaker: true }), "AI_DIALOGUE_INVALID_SEQUENCE"],
    ["pause plus interruption", validCompletion({ impossibleTiming: true }), "AI_DIALOGUE_INVALID_TIMING"]
  ])("rejects %s and never fabricates a fallback", async (_name, completion, code) => {
    const complete = vi.fn(async () => completion);
    const generator = new DynamicDialogueGenerator({ complete });

    await expect(
      generator.generate({
        batchIndex: 0,
        selection: { mode: "argument", intensity: "clear" },
        history: [],
        unresolvedTension: ""
      })
    ).rejects.toThrow(code);
    expect(complete).toHaveBeenCalledOnce();
  });
});

function asStreamObject(turn: unknown[]) {
  return {
    speaker: turn[0],
    text: turn[1],
    emotion: turn[2],
    intensity: turn[3],
    pace: turn[4],
    volume: turn[5],
    pause: turn[6],
    overlap: turn[7],
    behavior: turn[8],
    silence: turn[9],
    meaning: turn[10]
  };
}

class FakeCompletionClient implements DialogueCompletionClient {
  calls: ChatMessage[][] = [];
  constructor(private readonly content: string) {}
  async complete(messages: ChatMessage[]): Promise<string> {
    this.calls.push(messages);
    return this.content;
  }
}

class FakeStreamingCompletionClient implements DialogueCompletionClient {
  chunksPulled = 0;
  completeCalls = 0;
  constructor(private readonly chunks: string[]) {}
  async complete(): Promise<string> {
    this.completeCalls += 1;
    throw new Error("COMPLETE_MUST_NOT_BE_USED");
  }
  async *stream(): AsyncGenerator<string> {
    for (const chunk of this.chunks) {
      this.chunksPulled += 1;
      yield chunk;
    }
  }
}

function validCompletion(
  options: {
    turnCount?: number;
    repeatedSpeaker?: boolean;
    impossibleTiming?: boolean;
    leakedControl?: boolean;
  } = {}
): string {
  const texts = [
    "你终于肯来了。",
    "你先告诉我，你到底看见了多少。",
    "足够知道你没有说实话。",
    "我没说，是因为你根本不会信。",
    "你连让我判断的机会都没给。",
    "那你现在还愿意听吗？",
    "我坐在这里，就是答案。",
    "好，那这次我从头说。"
  ];
  const turnCount = options.turnCount ?? 8;
  const turns = texts.slice(0, turnCount).map((text, index) => [
    options.repeatedSpeaker && index === 1 ? "A" : index % 2 === 0 ? "A" : "B",
    options.leakedControl && index === 1 ? "overlap " + text : text,
    index === 1 ? 3 : index % 2 === 0 ? 5 : 11,
    68,
    -2,
    -3,
    options.impossibleTiming && index === 1 ? 200 : 0,
    index === 1 ? 180 : 0,
    "在防备里试探对方",
    index === 3 ? 760 : 0,
    index === 3 ? "两个人都在判断对方是否值得相信" : ""
  ]);
  return JSON.stringify({
    t: turns,
    u: "那封信是谁拿走的仍未说清",
    r: "B开始从否认转向试探性坦白"
  });
}
