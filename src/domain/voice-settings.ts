export const VOICE_PRESET_CATALOG = [
  {
    id: "cool_sister",
    name: "高冷御姐",
    gender: "female",
    genderLabel: "女声",
    description: "冷静、克制，受伤时更有反差",
    speaker: "zh_female_gaolengyujie_uranus_bigtts"
  },
  {
    id: "vivi",
    name: "Vivi 2.0",
    gender: "female",
    genderLabel: "女声",
    description: "活泼自然，情绪起伏更轻快",
    speaker: "zh_female_vv_uranus_bigtts"
  },
  {
    id: "charming_girlfriend",
    name: "魅力女友",
    gender: "female",
    genderLabel: "女声",
    description: "亲密感强，适合暧昧和拉扯",
    speaker: "zh_female_meilinvyou_saturn_bigtts"
  },
  {
    id: "smooth_female",
    name: "流畅女声",
    gender: "female",
    genderLabel: "女声",
    description: "清晰顺滑，适合快速交锋",
    speaker: "zh_female_santongyongns_saturn_bigtts"
  },
  {
    id: "refined_yichen",
    name: "儒雅逸辰",
    gender: "male",
    genderLabel: "男声",
    description: "温润沉稳，嘴硬时仍保留分寸",
    speaker: "zh_male_ruyayichen_saturn_bigtts"
  },
  {
    id: "dayi",
    name: "大壹",
    gender: "male",
    genderLabel: "男声",
    description: "厚实直接，争执时更有压迫感",
    speaker: "zh_male_dayi_saturn_bigtts"
  }
] as const;

export type VoicePresetId = (typeof VOICE_PRESET_CATALOG)[number]["id"];
export type VoicePreset = (typeof VOICE_PRESET_CATALOG)[number];

export interface VoiceSelection {
  voiceA: VoicePresetId;
  voiceB: VoicePresetId;
}

export const DEFAULT_VOICE_SELECTION: VoiceSelection = {
  voiceA: "cool_sister",
  voiceB: "refined_yichen"
};

export function parseVoiceSelection(value: unknown): VoiceSelection | undefined {
  if (value === undefined || value === null) return { ...DEFAULT_VOICE_SELECTION };
  if (typeof value !== "object") return undefined;
  const candidate = value as Record<string, unknown>;
  const voiceA = candidate.voiceA ?? DEFAULT_VOICE_SELECTION.voiceA;
  const voiceB = candidate.voiceB ?? DEFAULT_VOICE_SELECTION.voiceB;
  if (!isVoicePresetId(voiceA) || !isVoicePresetId(voiceB) || voiceA === voiceB) {
    return undefined;
  }
  return { voiceA, voiceB };
}

export function getVoicePreset(id: VoicePresetId): VoicePreset {
  return VOICE_PRESET_CATALOG.find((voice) => voice.id === id)!;
}

export function assignActorVoice(
  selection: VoiceSelection,
  actor: "A" | "B",
  voice: VoicePresetId
): VoiceSelection {
  if (actor === "A") {
    return voice === selection.voiceB
      ? { voiceA: voice, voiceB: selection.voiceA }
      : { ...selection, voiceA: voice };
  }
  return voice === selection.voiceA
    ? { voiceA: selection.voiceB, voiceB: voice }
    : { ...selection, voiceB: voice };
}

function isVoicePresetId(value: unknown): value is VoicePresetId {
  return (
    typeof value === "string" &&
    VOICE_PRESET_CATALOG.some((voice) => voice.id === value)
  );
}
