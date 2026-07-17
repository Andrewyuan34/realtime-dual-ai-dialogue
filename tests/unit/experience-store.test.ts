import { describe, expect, it } from "vitest";
import {
  createExperienceStore,
  selectDebugView,
  selectPlayerView
} from "../../src/web/experience-store.js";

describe("experience store", () => {
  it("moves through preparation, playback, pause and stop without invalid shortcuts", () => {
    const store = createExperienceStore();
    expect(store.getState().phase).toBe("intro");

    store.dispatch({ type: "START_REQUESTED" });
    expect(store.getState().phase).toBe("preparing");
    store.dispatch({ type: "PLAYBACK_READY", bufferSeconds: 12 });
    expect(store.getState().phase).toBe("playing");
    store.dispatch({ type: "PAUSE_REQUESTED" });
    expect(store.getState().phase).toBe("paused");
    store.dispatch({ type: "RESUME_REQUESTED" });
    expect(store.getState().phase).toBe("playing");
    store.dispatch({ type: "STOP_REQUESTED" });
    expect(store.getState().phase).toBe("stopped");
  });

  it("keeps future lines out of the player view but exposes them in debug mode", () => {
    const store = createExperienceStore();
    store.dispatch({
      type: "FUTURE_TIMELINE_RECEIVED",
      events: [
        { eventId: "e1", speaker: "A", text: "现在还不能让玩家看到。", startMs: 500 }
      ]
    });

    expect(JSON.stringify(selectPlayerView(store.getState()))).not.toContain("现在还不能");
    expect(selectDebugView(store.getState()).futureEvents[0]?.text).toContain("现在还不能");
  });

  it("represents interruption as two active speakers and keeps only 12 subtitle entries", () => {
    const store = createExperienceStore();
    for (let index = 0; index < 14; index += 1) {
      store.dispatch({
        type: "AUDIO_EVENT_STARTED",
        eventId: `e${index}`,
        speaker: index % 2 === 0 ? "A" : "B",
        text: `台词 ${index}`,
        behavior: "正常接话",
        overlapping: index === 13
      });
    }

    expect(store.getState().activeSpeakers).toEqual(["A", "B"]);
    expect(store.getState().subtitleHistory).toHaveLength(12);
    expect(store.getState().subtitleHistory[0]?.text).toBe("台词 2");
  });

  it("never confuses intentional silence with buffer underrun", () => {
    const store = createExperienceStore();
    store.dispatch({
      type: "INTENTIONAL_SILENCE_STARTED",
      meaning: "她在等他把谎话说完。"
    });
    expect(selectPlayerView(store.getState()).statusLabel).toBe("她在等他把谎话说完。");
    expect(store.getState().silenceKind).toBe("intentional");

    store.dispatch({ type: "BUFFER_UNDERRUN" });
    expect(selectPlayerView(store.getState()).statusLabel).toBe("正在重新接上对话…");
    expect(store.getState().silenceKind).toBe("underrun");
  });

  it("toggles the director console without changing playback state", () => {
    const store = createExperienceStore();
    store.dispatch({ type: "START_REQUESTED" });
    store.dispatch({ type: "PLAYBACK_READY", bufferSeconds: 9 });
    store.dispatch({ type: "DEBUG_TOGGLED" });

    expect(store.getState()).toMatchObject({ phase: "playing", debugOpen: true });
    store.dispatch({ type: "DEBUG_CLOSED" });
    expect(store.getState()).toMatchObject({ phase: "playing", debugOpen: false });
  });

  it("notifies subscribers until they unsubscribe and ignores invalid pause transitions", () => {
    const store = createExperienceStore();
    const phases: string[] = [];
    const unsubscribe = store.subscribe((state) => phases.push(state.phase));

    store.dispatch({ type: "PAUSE_REQUESTED" });
    store.dispatch({ type: "RESUME_REQUESTED" });
    expect(store.getState().phase).toBe("intro");
    unsubscribe();
    store.dispatch({ type: "START_REQUESTED" });

    expect(phases).toEqual(["intro", "intro"]);
  });

  it("moves provider failures into a recoverable error presentation", () => {
    const store = createExperienceStore();
    store.dispatch({ type: "START_REQUESTED" });
    store.dispatch({ type: "PLAYBACK_FAILED", message: "语音服务暂时没有接上" });

    expect(store.getState()).toMatchObject({
      phase: "error",
      errorMessage: "语音服务暂时没有接上",
      activeSpeakers: []
    });
    expect(selectPlayerView(store.getState()).statusLabel).toBe("语音服务暂时没有接上");
    store.dispatch({ type: "START_REQUESTED" });
    expect(store.getState().phase).toBe("preparing");
  });

  it("clears the old performance when the user changes relationship state", () => {
    const store = createExperienceStore();
    store.dispatch({
      type: "AUDIO_EVENT_STARTED",
      eventId: "old-line",
      speaker: "A",
      text: "旧场景台词",
      behavior: "争吵",
      overlapping: false
    });
    store.dispatch({
      type: "FUTURE_TIMELINE_RECEIVED",
      events: [{ eventId: "future", speaker: "B", text: "旧缓存", startMs: 500 }]
    });

    store.dispatch({ type: "SCENE_CHANGED" });

    expect(store.getState()).toMatchObject({
      phase: "preparing",
      activeSpeakers: [],
      subtitleHistory: [],
      futureEvents: [],
      silenceKind: "none"
    });
  });
});
