export const DIALOGUE_MODES = [
  "flirt",
  "argument",
  "sarcasm",
  "gossip",
  "cold_war",
  "confrontation"
] as const;

export type DialogueMode = (typeof DIALOGUE_MODES)[number];

export const DIALOGUE_INTENSITIES = ["restrained", "clear", "unfiltered"] as const;
export type DialogueIntensity = (typeof DIALOGUE_INTENSITIES)[number];

export interface DialogueSelection {
  mode: DialogueMode;
  intensity: DialogueIntensity;
}

export type DialogueSessionSelection = DialogueSelection & VoiceSelection;

export interface DialogueModeDescriptor {
  id: DialogueMode;
  title: string;
  shortTitle: string;
  description: string;
  premise: string;
  motiveA: string;
  motiveB: string;
}

export const DIALOGUE_MODE_CATALOG: readonly DialogueModeDescriptor[] = [
  {
    id: "flirt",
    title: "暧昧试探",
    shortTitle: "暧昧",
    description: "每句话都留一半，等对方先越界。",
    premise: "他们都听懂了暗示，但谁也不肯先承认。",
    motiveA: "想确认那句话是不是暗示",
    motiveB: "享受靠近又不说破"
  },
  {
    id: "argument",
    title: "正面争吵",
    shortTitle: "吵架",
    description: "旧账、打断和一句比一句更重的话。",
    premise: "问题早就不是那封信，而是谁从没认真听过谁。",
    motiveA: "想把所有旧账一次说清",
    motiveB: "不愿再独自承担指责"
  },
  {
    id: "sarcasm",
    title: "阴阳怪气",
    shortTitle: "讽刺",
    description: "表面客气，字字都在碰对方痛处。",
    premise: "他们仍然保持礼貌，只是礼貌已经有了锋刃。",
    motiveA: "用玩笑逼他承认真相",
    motiveB: "假装听不懂每一句暗刺"
  },
  {
    id: "gossip",
    title: "背后吐槽",
    shortTitle: "吐槽",
    description: "共同的秘密让两个人突然站到一边。",
    premise: "只要门没有打开，这些话就只属于他们。",
    motiveA: "终于找到一个能一起吐槽的人",
    motiveB: "知道得比表现出来的更多"
  },
  {
    id: "cold_war",
    title: "冷战松动",
    shortTitle: "冷战",
    description: "长久沉默里，偶尔露出一点舍不得。",
    premise: "他们已经三天没说话，却都记得对方怕冷。",
    motiveA: "想和好但不愿先低头",
    motiveB: "等一句真正的道歉"
  },
  {
    id: "confrontation",
    title: "秘密对质",
    shortTitle: "对质",
    description: "围绕一封被藏起来的信步步逼近。",
    premise: "他们都知道那封信存在，但没人愿意先承认。",
    motiveA: "想得到一个解释",
    motiveB: "想让秘密再晚一点揭开"
  }
];

export const DIALOGUE_INTENSITY_CATALOG = [
  { id: "restrained" as const, title: "克制", description: "停顿更多，情绪藏在尾音里" },
  { id: "clear" as const, title: "明显", description: "意图清楚，偶尔打断" },
  { id: "unfiltered" as const, title: "失控", description: "更快、更响、更容易抢话" }
] as const;

export const DEFAULT_DIALOGUE_SELECTION: DialogueSelection = {
  mode: "confrontation",
  intensity: "clear"
};

export function parseDialogueSelection(value: unknown): DialogueSelection | undefined {
  if (value === undefined || value === null) return { ...DEFAULT_DIALOGUE_SELECTION };
  if (typeof value !== "object") return undefined;
  const candidate = value as Record<string, unknown>;
  const mode = candidate.mode ?? DEFAULT_DIALOGUE_SELECTION.mode;
  const intensity = candidate.intensity ?? DEFAULT_DIALOGUE_SELECTION.intensity;
  if (!isIncluded(DIALOGUE_MODES, mode) || !isIncluded(DIALOGUE_INTENSITIES, intensity)) {
    return undefined;
  }
  return { mode, intensity };
}

export function getDialogueMode(mode: DialogueMode): DialogueModeDescriptor {
  return DIALOGUE_MODE_CATALOG.find((item) => item.id === mode)!;
}

function isIncluded<const T extends readonly string[]>(values: T, value: unknown): value is T[number] {
  return typeof value === "string" && values.includes(value as T[number]);
}
import type { VoiceSelection } from "./voice-settings.js";
