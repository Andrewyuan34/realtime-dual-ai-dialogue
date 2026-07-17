export type ExperiencePhase =
  | "intro"
  | "preparing"
  | "playing"
  | "paused"
  | "stopped"
  | "error";

export type Speaker = "A" | "B";

export interface FutureEvent {
  eventId: string;
  speaker: Speaker;
  text: string;
  startMs: number;
}

export interface SubtitleEntry {
  eventId: string;
  speaker: Speaker;
  text: string;
}

export interface ExperienceState {
  phase: ExperiencePhase;
  debugOpen: boolean;
  activeSpeakers: Speaker[];
  subtitleHistory: SubtitleEntry[];
  currentBehavior: string;
  silenceKind: "none" | "intentional" | "underrun";
  silenceMeaning: string;
  bufferSeconds: number;
  futureEvents: FutureEvent[];
  errorMessage: string;
}

export type ExperienceAction =
  | { type: "START_REQUESTED" }
  | { type: "SCENE_CHANGED" }
  | { type: "PLAYBACK_READY"; bufferSeconds: number }
  | { type: "PAUSE_REQUESTED" }
  | { type: "RESUME_REQUESTED" }
  | { type: "STOP_REQUESTED" }
  | { type: "PLAYBACK_FAILED"; message: string }
  | { type: "DEBUG_TOGGLED" }
  | { type: "DEBUG_CLOSED" }
  | { type: "FUTURE_TIMELINE_RECEIVED"; events: FutureEvent[] }
  | {
      type: "AUDIO_EVENT_STARTED";
      eventId: string;
      speaker: Speaker;
      text: string;
      behavior: string;
      overlapping: boolean;
    }
  | { type: "INTENTIONAL_SILENCE_STARTED"; meaning: string }
  | { type: "BUFFER_UNDERRUN" };

const initialState: ExperienceState = {
  phase: "intro",
  debugOpen: false,
  activeSpeakers: [],
  subtitleHistory: [],
  currentBehavior: "",
  silenceKind: "none",
  silenceMeaning: "",
  bufferSeconds: 0,
  futureEvents: [],
  errorMessage: ""
};

export function createExperienceStore() {
  let state = { ...initialState };
  const listeners = new Set<(state: ExperienceState) => void>();
  return {
    getState: () => state,
    dispatch(action: ExperienceAction): void {
      state = reduceExperience(state, action);
      for (const listener of listeners) listener(state);
    },
    subscribe(listener: (state: ExperienceState) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}

export function reduceExperience(
  state: ExperienceState,
  action: ExperienceAction
): ExperienceState {
  switch (action.type) {
    case "START_REQUESTED":
      return { ...state, phase: "preparing" };
    case "SCENE_CHANGED":
      return {
        ...state,
        phase: "preparing",
        activeSpeakers: [],
        subtitleHistory: [],
        currentBehavior: "",
        silenceKind: "none",
        silenceMeaning: "",
        bufferSeconds: 0,
        futureEvents: [],
        errorMessage: ""
      };
    case "PLAYBACK_READY":
      return { ...state, phase: "playing", bufferSeconds: action.bufferSeconds };
    case "PAUSE_REQUESTED":
      return state.phase === "playing" ? { ...state, phase: "paused" } : state;
    case "RESUME_REQUESTED":
      return state.phase === "paused" ? { ...state, phase: "playing" } : state;
    case "STOP_REQUESTED":
      return { ...state, phase: "stopped", activeSpeakers: [] };
    case "PLAYBACK_FAILED":
      return {
        ...state,
        phase: "error",
        activeSpeakers: [],
        silenceKind: "none",
        errorMessage: action.message
      };
    case "DEBUG_TOGGLED":
      return { ...state, debugOpen: !state.debugOpen };
    case "DEBUG_CLOSED":
      return { ...state, debugOpen: false };
    case "FUTURE_TIMELINE_RECEIVED":
      return { ...state, futureEvents: action.events.slice() };
    case "AUDIO_EVENT_STARTED": {
      const previousSpeaker = state.activeSpeakers.at(-1);
      const activeSpeakers =
        action.overlapping && previousSpeaker !== undefined && previousSpeaker !== action.speaker
          ? [previousSpeaker, action.speaker]
          : [action.speaker];
      const subtitleHistory = [
        ...state.subtitleHistory,
        { eventId: action.eventId, speaker: action.speaker, text: action.text }
      ].slice(-12);
      return {
        ...state,
        activeSpeakers,
        subtitleHistory,
        currentBehavior: action.behavior,
        silenceKind: "none",
        silenceMeaning: ""
      };
    }
    case "INTENTIONAL_SILENCE_STARTED":
      return {
        ...state,
        activeSpeakers: [],
        currentBehavior: "有意沉默",
        silenceKind: "intentional",
        silenceMeaning: action.meaning
      };
    case "BUFFER_UNDERRUN":
      return {
        ...state,
        activeSpeakers: [],
        currentBehavior: "",
        silenceKind: "underrun",
        silenceMeaning: ""
      };
  }
}

export function selectPlayerView(state: ExperienceState) {
  return {
    phase: state.phase,
    activeSpeakers: state.activeSpeakers,
    subtitles: state.subtitleHistory,
    behavior: state.currentBehavior,
    statusLabel:
      state.phase === "error"
        ? state.errorMessage
        : state.silenceKind === "intentional"
        ? state.silenceMeaning
        : state.silenceKind === "underrun"
          ? "正在重新接上对话…"
          : ""
  };
}

export function selectDebugView(state: ExperienceState) {
  return {
    bufferSeconds: state.bufferSeconds,
    futureEvents: state.futureEvents,
    silenceKind: state.silenceKind
  };
}
