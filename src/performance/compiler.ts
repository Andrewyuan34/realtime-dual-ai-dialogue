export interface SpeakPerformanceIntent {
  eventId: string;
  speaker: "A" | "B";
  text: string;
  primaryEmotion: string;
  emotionIntensity: number;
  pace: number;
  volume: number;
  pauseBeforeMs: number;
  overlapPreviousMs: number;
}

export interface CompiledSpeakJob {
  eventId: string;
  speaker: "A" | "B";
  text: string;
  contextTexts: string[];
  speechRate: number;
  loudnessRate: number;
  timeline: {
    pauseBeforeMs: number;
    overlapPreviousMs: number;
  };
}

const STYLE_BY_EMOTION: Readonly<Record<string, string>> = {
  calm: "自然、平静、放松地说，不要刻意表演。",
  curious: "带着真实的好奇和试探，尾音略有追问感，但不要像审讯。",
  happy: "有自然流露的愉快和笑意，保持生活化，不要播音腔。",
  nervous: "有些紧张和犹豫，但仍努力保持正常；停顿自然，不要夸张。",
  impatient: "略显不耐烦，表达短促直接，但不要失控喊叫。",
  hurt: "感到受伤却试图掩饰，声音克制，避免哭腔过度。",
  sad: "情绪低落，声音略沉，留有呼吸感，不要过度哭腔。",
  angry: "明显生气、咬字直接，允许短促用力，但不要持续喊叫。",
  suppressed_anger: "表面平静，但明显在压抑愤怒；语气克制、紧绷，不要喊叫。",
  sarcastic: "表面礼貌轻松，实际带刺；重音落在反话上，不要演成夸张喜剧。",
  disgusted: "带一点嫌弃和不认同，语气收着，不要粗暴。",
  serious: "认真、直接，降低玩笑感，让每个关键信息都清楚。",
  surprised: "短暂而真实地意外，起音稍快，随后恢复自然语气。"
};

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function compileSpeakEvent(intent: SpeakPerformanceIntent): CompiledSpeakJob {
  return {
    eventId: intent.eventId,
    speaker: intent.speaker,
    text: intent.text,
    contextTexts: [
      STYLE_BY_EMOTION[intent.primaryEmotion] ??
        "根据台词语义自然表达当前情绪，不要读出任何控制说明。"
    ],
    speechRate: clamp(intent.pace, -30, 35),
    loudnessRate: clamp(intent.volume, -20, 25),
    timeline: {
      pauseBeforeMs: Math.max(0, intent.pauseBeforeMs),
      overlapPreviousMs: clamp(intent.overlapPreviousMs, 0, 350)
    }
  };
}
