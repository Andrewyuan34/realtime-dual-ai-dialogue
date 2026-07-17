export interface CharacterEmotionalState {
  valence: number;
  arousal: number;
  trust: number;
  dominance: number;
  restraint: number;
}

export type EmotionalDelta = CharacterEmotionalState;

export interface EmotionalTrigger {
  majorTrigger: boolean;
  evidence: string;
}

const INERTIA_LIMITS: Readonly<Record<keyof EmotionalDelta, number>> = {
  valence: 0.25,
  arousal: 0.3,
  trust: 0.15,
  dominance: 0.25,
  restraint: 0.3
};

const VALUE_RANGES: Readonly<
  Record<keyof CharacterEmotionalState, readonly [number, number]>
> = {
  valence: [-1, 1],
  arousal: [0, 1],
  trust: [0, 1],
  dominance: [0, 1],
  restraint: [0, 1]
};

function round(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function applyEmotionalDelta(
  state: CharacterEmotionalState,
  delta: EmotionalDelta,
  trigger?: EmotionalTrigger
): CharacterEmotionalState {
  const hasMajorTrigger = trigger?.majorTrigger === true;

  if (hasMajorTrigger && trigger.evidence.trim().length === 0) {
    throw new Error("MAJOR_TRIGGER_EVIDENCE_REQUIRED");
  }

  for (const key of Object.keys(INERTIA_LIMITS) as Array<keyof EmotionalDelta>) {
    if (!Number.isFinite(delta[key])) {
      throw new Error(`EMOTIONAL_DELTA_NOT_FINITE:${key}`);
    }

    if (!hasMajorTrigger && Math.abs(delta[key]) > INERTIA_LIMITS[key]) {
      throw new Error(`EMOTIONAL_INERTIA_EXCEEDED:${key}`);
    }
  }

  const next = {} as CharacterEmotionalState;
  for (const key of Object.keys(VALUE_RANGES) as Array<keyof CharacterEmotionalState>) {
    const [minimum, maximum] = VALUE_RANGES[key];
    const value = round(state[key] + delta[key]);
    if (value < minimum || value > maximum) {
      throw new Error(`EMOTIONAL_STATE_OUT_OF_RANGE:${key}`);
    }
    next[key] = value;
  }

  return next;
}
