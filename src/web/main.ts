import "./styles.css";
import {
  activateAudioContext,
  beginAudioContextActivation
} from "./audio-context-activation.js";
import { AudioClockEventQueue } from "./audio-clock-event-queue.js";
import {
  DEFAULT_DIALOGUE_SELECTION,
  DIALOGUE_INTENSITY_CATALOG,
  DIALOGUE_MODE_CATALOG,
  getDialogueMode,
  type DialogueIntensity,
  type DialogueMode,
  type DialogueSelection
} from "../domain/dialogue-settings.js";
import {
  DEFAULT_VOICE_SELECTION,
  VOICE_PRESET_CATALOG,
  assignActorVoice,
  getVoicePreset,
  type VoicePresetId,
  type VoiceSelection
} from "../domain/voice-settings.js";
import { RemoteBatchSource } from "./remote-batch-source.js";
import { createExperienceStore, selectDebugView, selectPlayerView } from "./experience-store.js";
import { PcmPlaybackEngine } from "./pcm-playback-engine.js";
import { retryPreparedPlayback } from "./retry-orchestration.js";
import { RollingPlaybackCoordinator, type PlaybackBatch } from "./rolling-playback-coordinator.js";

const app = document.querySelector<HTMLDivElement>("#app")!;
const store = createExperienceStore();
let audioContext: AudioContext | undefined;
let coordinator: RollingPlaybackCoordinator | undefined;
let healthTimer: number | undefined;
let interfaceFrame: number | undefined;
let interfaceQueue: AudioClockEventQueue<InterfaceEvent> | undefined;
let debugTrigger: HTMLElement | null = null;
let longPressTimer: number | undefined;
let providerConfigured = false;
let activeSource: RemoteBatchSource | undefined;
let lastFailureCode: string | undefined;
let dialogueSelection: DialogueSelection = { ...DEFAULT_DIALOGUE_SELECTION };
let draftSelection: DialogueSelection = { ...dialogueSelection };
let voiceSelection: VoiceSelection = { ...DEFAULT_VOICE_SELECTION };
let draftVoiceSelection: VoiceSelection = { ...voiceSelection };

app.innerHTML = `
  <main class="experience" data-phase="intro">
    <header class="topbar">
      <div class="brand"><span class="brand-mark"></span><span>余音未尽</span></div>
      <button class="signal" id="debug-signal" aria-label="系统状态，长按打开导演台">
        <span></span><span class="signal-copy">检测实时服务</span>
      </button>
    </header>

    <section class="intro" id="intro">
      <p class="eyebrow">凌晨 00:47 · 末班车之后</p>
      <h1>有些真话，<br><em>总在沉默之后。</em></h1>
      <p class="premise" id="premise">他们都知道那封信存在，但没人愿意先承认。</p>
      <div class="intro-cast" aria-label="登场角色">
        <div><span class="cast-dot cast-dot-a"></span><strong>林默</strong><small id="motive-a">想得到一个解释</small></div>
        <i></i>
        <div><span class="cast-dot cast-dot-b"></span><strong>周屿</strong><small id="motive-b">想让秘密再晚一点揭开</small></div>
      </div>
      <section class="intro-director" aria-label="选择聊天状态">
        <div class="picker-heading"><span>今晚让他们怎么聊</span><small>演出中仍可切换</small></div>
        <div class="mode-rail" id="intro-mode-options"></div>
        <div class="intensity-rail" id="intro-intensity-options" aria-label="情绪力度"></div>
        <div class="intro-voice-cast">
          <div class="picker-heading"><span>演员声线</span><small>男女声均可自由换位</small></div>
          <div class="voice-selector-grid compact">
            <label><span>林默</span><select id="intro-voice-a" aria-label="选择林默的声线"></select></label>
            <label><span>周屿</span><select id="intro-voice-b" aria-label="选择周屿的声线"></select></label>
          </div>
        </div>
      </section>
      <button class="primary" id="start-button"><span>让他们开口</span><b>→</b></button>
      <p class="headphone">正在检测方舟文本模型与豆包 TTS</p>
    </section>

    <section class="stage" id="stage" aria-live="polite" hidden>
      <div class="scene-label"><span></span>末班车之后 · 持续演出</div>
      <button class="state-chip" id="state-button" aria-label="调整当前关系与演员声线">
        <small id="state-voice-label">高冷御姐 × 儒雅逸辰</small><b id="state-label">秘密对质 · 明显</b><i>调节</i>
      </button>
      <div class="actors">
        <article class="actor actor-a" data-speaker="A">
          <div class="portrait"><div class="portrait-core">林</div><i></i><i></i></div>
          <p>林默</p><small id="stage-motive-a">想得到一个解释</small>
        </article>
        <div class="relation" aria-hidden="true"><span></span><i></i><b></b></div>
        <article class="actor actor-b" data-speaker="B">
          <div class="portrait"><div class="portrait-core">周</div><i></i><i></i></div>
          <p>周屿</p><small id="stage-motive-b">想让秘密再晚一点揭开</small>
        </article>
      </div>
      <div class="dialogue">
        <p class="behavior" id="behavior">他们还没有开口</p>
        <div class="subtitle" id="subtitle"><span></span><p>正在为这场对话留出一点呼吸……</p></div>
        <p class="previous" id="previous"></p>
      </div>
      <div class="controls">
        <button id="pause-button" aria-label="暂停对话"><span>Ⅱ</span></button>
        <button id="retry-button" aria-label="重新连接语音服务" hidden><span>重新连接</span></button>
        <button id="stop-button" aria-label="结束本次对话"><span>结束旁听</span></button>
      </div>
      <p class="debug-hint">Ctrl / ⌘ + Shift + D · 导演台</p>
    </section>

    <div class="state-backdrop" id="state-backdrop" hidden></div>
    <section class="state-sheet" id="state-sheet" aria-label="关系状态导演器" aria-hidden="true" inert>
      <header>
        <div><small>RELATION DIRECTOR</small><h2>把关系和声音推向哪里？</h2></div>
        <button id="state-close" aria-label="关闭关系状态面板">×</button>
      </header>
      <p class="state-lead">切换关系或声线会淡出当前缓存，并用新的演员配置重新开始这一幕。</p>
      <div class="state-mode-grid" id="state-mode-options"></div>
      <div class="state-intensity">
        <div class="picker-heading"><span>情绪力度</span><small id="intensity-description"></small></div>
        <div class="intensity-rail" id="state-intensity-options"></div>
      </div>
      <div class="state-voices">
        <div class="picker-heading"><span>演员声线</span><small>选择相同声线时会自动交换角色</small></div>
        <div class="voice-selector-grid">
          <label><span><b>林默</b><small id="state-voice-a-description"></small></span><select id="state-voice-a" aria-label="选择林默的声线"></select></label>
          <label><span><b>周屿</b><small id="state-voice-b-description"></small></span><select id="state-voice-b" aria-label="选择周屿的声线"></select></label>
        </div>
      </div>
      <button class="state-apply" id="state-apply"><span>让关系转向这里</span><b>→</b></button>
    </section>

    <div class="drawer-backdrop" id="drawer-backdrop" hidden></div>
    <aside class="director" id="director" aria-label="导演调试台" aria-hidden="true">
      <header><div><small>DIRECTOR CONSOLE</small><h2>演出正在怎样发生</h2></div><button id="debug-close" aria-label="关闭导演台">×</button></header>
      <div class="debug-grid">
        <section><small>可播放库存</small><strong id="debug-buffer">0.0<em>s</em></strong><div class="meter"><i id="debug-meter"></i></div></section>
        <section><small>已排入批次</small><strong id="debug-batches">0</strong><p>目标水位 30 秒</p></section>
      </div>
      <section class="debug-section"><div class="section-title"><h3>未来时间轴</h3><span>未播放 · 玩家不可见</span></div><ol class="timeline" id="debug-timeline"></ol></section>
      <section class="debug-section"><div class="section-title"><h3>运行证据</h3><span>实时</span></div><div class="evidence"><p><span>AudioContext</span><b id="debug-clock">0.000s</b></p><p><span>沉默分类</span><b id="debug-silence">none</b></p><p><span>音频来源</span><b id="debug-source">检测中</b></p></div></section>
      <p class="debug-note">真实豆包 TTS 接入后，这里将显示首包延迟、生产倍率、情绪向量与供应商事件；玩家舞台不会因此增加技术信息。</p>
    </aside>
  </main>`;

const elements = {
  experience: app.querySelector<HTMLElement>(".experience")!,
  intro: app.querySelector<HTMLElement>("#intro")!,
  stage: app.querySelector<HTMLElement>("#stage")!,
  start: app.querySelector<HTMLButtonElement>("#start-button")!,
  pause: app.querySelector<HTMLButtonElement>("#pause-button")!,
  retry: app.querySelector<HTMLButtonElement>("#retry-button")!,
  stop: app.querySelector<HTMLButtonElement>("#stop-button")!,
  premise: app.querySelector<HTMLElement>("#premise")!,
  motiveA: app.querySelector<HTMLElement>("#motive-a")!,
  motiveB: app.querySelector<HTMLElement>("#motive-b")!,
  stageMotiveA: app.querySelector<HTMLElement>("#stage-motive-a")!,
  stageMotiveB: app.querySelector<HTMLElement>("#stage-motive-b")!,
  introModes: app.querySelector<HTMLElement>("#intro-mode-options")!,
  introIntensities: app.querySelector<HTMLElement>("#intro-intensity-options")!,
  introVoiceA: app.querySelector<HTMLSelectElement>("#intro-voice-a")!,
  introVoiceB: app.querySelector<HTMLSelectElement>("#intro-voice-b")!,
  stateButton: app.querySelector<HTMLButtonElement>("#state-button")!,
  stateLabel: app.querySelector<HTMLElement>("#state-label")!,
  stateVoiceLabel: app.querySelector<HTMLElement>("#state-voice-label")!,
  stateSheet: app.querySelector<HTMLElement>("#state-sheet")!,
  stateBackdrop: app.querySelector<HTMLElement>("#state-backdrop")!,
  stateClose: app.querySelector<HTMLButtonElement>("#state-close")!,
  stateModes: app.querySelector<HTMLElement>("#state-mode-options")!,
  stateIntensities: app.querySelector<HTMLElement>("#state-intensity-options")!,
  intensityDescription: app.querySelector<HTMLElement>("#intensity-description")!,
  stateVoiceA: app.querySelector<HTMLSelectElement>("#state-voice-a")!,
  stateVoiceB: app.querySelector<HTMLSelectElement>("#state-voice-b")!,
  stateVoiceADescription: app.querySelector<HTMLElement>("#state-voice-a-description")!,
  stateVoiceBDescription: app.querySelector<HTMLElement>("#state-voice-b-description")!,
  stateApply: app.querySelector<HTMLButtonElement>("#state-apply")!,
  behavior: app.querySelector<HTMLElement>("#behavior")!,
  subtitle: app.querySelector<HTMLElement>("#subtitle")!,
  previous: app.querySelector<HTMLElement>("#previous")!,
  signal: app.querySelector<HTMLButtonElement>("#debug-signal")!,
  director: app.querySelector<HTMLElement>("#director")!,
  backdrop: app.querySelector<HTMLElement>("#drawer-backdrop")!,
  close: app.querySelector<HTMLButtonElement>("#debug-close")!,
  buffer: app.querySelector<HTMLElement>("#debug-buffer")!,
  meter: app.querySelector<HTMLElement>("#debug-meter")!,
  batches: app.querySelector<HTMLElement>("#debug-batches")!,
  timeline: app.querySelector<HTMLOListElement>("#debug-timeline")!,
  clock: app.querySelector<HTMLElement>("#debug-clock")!,
  silence: app.querySelector<HTMLElement>("#debug-silence")!,
  source: app.querySelector<HTMLElement>("#debug-source")!
};

store.subscribe(render);
elements.start.addEventListener("click", () => void startExperience());
elements.pause.addEventListener("click", () => void togglePause());
elements.retry.addEventListener("click", () => void retryPlayback());
elements.stop.addEventListener("click", stopExperience);
elements.introModes.addEventListener("click", handleIntroModeSelection);
elements.introIntensities.addEventListener("click", handleIntroIntensitySelection);
elements.introVoiceA.addEventListener("change", () => handleIntroVoiceSelection("A"));
elements.introVoiceB.addEventListener("change", () => handleIntroVoiceSelection("B"));
elements.stateButton.addEventListener("click", openStateSheet);
elements.stateClose.addEventListener("click", closeStateSheet);
elements.stateBackdrop.addEventListener("click", closeStateSheet);
elements.stateModes.addEventListener("click", handleDraftModeSelection);
elements.stateIntensities.addEventListener("click", handleDraftIntensitySelection);
elements.stateVoiceA.addEventListener("change", () => handleDraftVoiceSelection("A"));
elements.stateVoiceB.addEventListener("change", () => handleDraftVoiceSelection("B"));
elements.stateApply.addEventListener("click", () => void applyDraftSelection());
elements.close.addEventListener("click", closeDebug);
elements.backdrop.addEventListener("click", closeDebug);
elements.signal.addEventListener("pointerdown", beginLongPress);
elements.signal.addEventListener("pointerup", cancelLongPress);
elements.signal.addEventListener("pointerleave", cancelLongPress);
document.addEventListener("keydown", handleKeydown);
render(store.getState());
renderDialogueControls();
void detectProvider();

async function startExperience(transitionFromIntro = !elements.intro.hidden): Promise<void> {
  lastFailureCode = undefined;
  store.dispatch({ type: "START_REQUESTED" });
  const activation = beginAudioContextActivation(
    () => new AudioContext()
  );
  audioContext = activation.context;
  const audioReady = withTimeout(
    activation.ready,
    4_000,
    "AUDIO_CONTEXT_ACTIVATION_TIMEOUT"
  );
  if (transitionFromIntro) elements.intro.classList.add("leaving");
  const stageTransition = transitionFromIntro
    ? delay(420).then(() => {
        elements.intro.hidden = true;
        elements.stage.hidden = false;
      })
    : Promise.resolve().then(() => {
        elements.stage.hidden = false;
      });
  try {
    interfaceQueue = new AudioClockEventQueue(audioContext, dispatchInterfaceEvent);
    const pcmEngine = new PcmPlaybackEngine(audioContext);
    activeSource = new RemoteBatchSource({
      selection: { ...dialogueSelection, ...voiceSelection }
    });
    coordinator = new RollingPlaybackCoordinator({
      clock: audioContext,
      source: activeSource,
      startupSeconds: 4,
      engine: {
        scheduleBatch(batch, anchorTime) {
          return pcmEngine.scheduleBatch(batch.plan, batch.pcmByEventId, anchorTime);
        }
      },
      onBatch: scheduleInterfaceEvents,
      onUnderrun() {
        store.dispatch({ type: "BUFFER_UNDERRUN" });
      }
    });
    interfaceFrame = requestAnimationFrame(tickInterface);
    healthTimer = window.setInterval(() => {
      coordinator?.checkHealth();
      void coordinator?.refill().catch(handlePlaybackFailure);
      renderDebugMetrics();
    }, 500);
    await Promise.all([stageTransition, coordinator.refill(), audioReady]);
    const snapshot = coordinator.getSnapshot();
    store.dispatch({
      type: "PLAYBACK_READY",
      bufferSeconds: Math.floor(snapshot.bufferSeconds)
    });
    lastFailureCode = undefined;
  } catch (error) {
    handlePlaybackFailure(error);
  }
}

function tickInterface(): void {
  interfaceQueue?.tick();
  interfaceFrame = requestAnimationFrame(tickInterface);
}

function scheduleInterfaceEvents(batch: PlaybackBatch, anchorTime: number): void {
  const future = batch.plan.items
    .filter((item) => item.kind === "audio")
    .map((item) => ({ eventId: item.eventId, speaker: item.speaker, text: item.text, startMs: item.startMs }));
  store.dispatch({ type: "FUTURE_TIMELINE_RECEIVED", events: future });
  interfaceQueue?.enqueue(
    batch.plan.items.map((item) => ({
      at: anchorTime + item.startMs / 1_000,
      value:
        item.kind === "intentional_silence"
          ? ({ kind: "silence", meaning: item.meaning } as const)
          : ({
              kind: "audio",
              eventId: item.eventId,
              speaker: item.speaker,
              text: item.text,
              behavior: item.behavior,
              overlapping: item.overlapPreviousMs > 0
            } as const)
    }))
  );
}

type InterfaceEvent =
  | { kind: "silence"; meaning: string }
  | {
      kind: "audio";
      eventId: string;
      speaker: "A" | "B";
      text: string;
      behavior: string | undefined;
      overlapping: boolean;
    };

function dispatchInterfaceEvent(event: InterfaceEvent): void {
  if (event.kind === "silence") {
    store.dispatch({ type: "INTENTIONAL_SILENCE_STARTED", meaning: event.meaning });
    return;
  }
  store.dispatch({
    type: "AUDIO_EVENT_STARTED",
    eventId: event.eventId,
    speaker: event.speaker,
    text: event.text,
    behavior: event.behavior ?? behaviorFor(event.text),
    overlapping: event.overlapping
  });
}

async function togglePause(): Promise<void> {
  if (!audioContext) return;
  if (store.getState().phase === "playing") {
    await audioContext.suspend();
    store.dispatch({ type: "PAUSE_REQUESTED" });
  } else if (store.getState().phase === "paused") {
    await audioContext.resume();
    store.dispatch({ type: "RESUME_REQUESTED" });
  }
}

function stopExperience(): void {
  cleanupRuntime(true);
  store.dispatch({ type: "STOP_REQUESTED" });
}

function handleIntroModeSelection(event: Event): void {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-mode]");
  if (!button) return;
  dialogueSelection = { ...dialogueSelection, mode: button.dataset.mode as DialogueMode };
  draftSelection = { ...dialogueSelection };
  renderDialogueControls();
}

function handleIntroIntensitySelection(event: Event): void {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-intensity]");
  if (!button) return;
  dialogueSelection = {
    ...dialogueSelection,
    intensity: button.dataset.intensity as DialogueIntensity
  };
  draftSelection = { ...dialogueSelection };
  renderDialogueControls();
}

function handleIntroVoiceSelection(actor: "A" | "B"): void {
  const select = actor === "A" ? elements.introVoiceA : elements.introVoiceB;
  voiceSelection = assignActorVoice(voiceSelection, actor, select.value as VoicePresetId);
  draftVoiceSelection = { ...voiceSelection };
  renderDialogueControls();
}

function handleDraftModeSelection(event: Event): void {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-mode]");
  if (!button) return;
  draftSelection = { ...draftSelection, mode: button.dataset.mode as DialogueMode };
  renderStateSheetControls();
}

function handleDraftIntensitySelection(event: Event): void {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-intensity]");
  if (!button) return;
  draftSelection = {
    ...draftSelection,
    intensity: button.dataset.intensity as DialogueIntensity
  };
  renderStateSheetControls();
}

function handleDraftVoiceSelection(actor: "A" | "B"): void {
  const select = actor === "A" ? elements.stateVoiceA : elements.stateVoiceB;
  draftVoiceSelection = assignActorVoice(
    draftVoiceSelection,
    actor,
    select.value as VoicePresetId
  );
  renderStateSheetControls();
}

function openStateSheet(): void {
  draftSelection = { ...dialogueSelection };
  draftVoiceSelection = { ...voiceSelection };
  renderStateSheetControls();
  elements.stateBackdrop.hidden = false;
  elements.stateSheet.removeAttribute("inert");
  elements.stateSheet.classList.add("open");
  elements.stateSheet.setAttribute("aria-hidden", "false");
  elements.stateClose.focus();
}

function closeStateSheet(): void {
  elements.stateSheet.classList.remove("open");
  elements.stateSheet.setAttribute("aria-hidden", "true");
  elements.stateSheet.setAttribute("inert", "");
  elements.stateBackdrop.hidden = true;
  elements.stateButton.focus();
}

async function applyDraftSelection(): Promise<void> {
  const relationshipChanged =
    draftSelection.mode !== dialogueSelection.mode ||
    draftSelection.intensity !== dialogueSelection.intensity;
  const voiceChanged =
    draftVoiceSelection.voiceA !== voiceSelection.voiceA ||
    draftVoiceSelection.voiceB !== voiceSelection.voiceB;
  const changed = relationshipChanged || voiceChanged;
  dialogueSelection = { ...draftSelection };
  voiceSelection = { ...draftVoiceSelection };
  closeStateSheet();
  renderDialogueControls();
  if (!changed || elements.stage.hidden || store.getState().phase === "stopped") return;
  cleanupRuntime(true);
  store.dispatch({ type: "SCENE_CHANGED" });
  await startExperience(false);
}

function renderDialogueControls(): void {
  const mode = getDialogueMode(dialogueSelection.mode);
  const intensity = DIALOGUE_INTENSITY_CATALOG.find(
    (item) => item.id === dialogueSelection.intensity
  )!;
  elements.experience.dataset.mode = dialogueSelection.mode;
  elements.premise.textContent = mode.premise;
  elements.motiveA.textContent = mode.motiveA;
  elements.motiveB.textContent = mode.motiveB;
  elements.stageMotiveA.textContent = mode.motiveA;
  elements.stageMotiveB.textContent = mode.motiveB;
  elements.stateLabel.textContent = `${mode.title} · ${intensity.title}`;
  elements.stateVoiceLabel.textContent = `${getVoicePreset(voiceSelection.voiceA).name} × ${getVoicePreset(voiceSelection.voiceB).name}`;
  elements.introModes.innerHTML = DIALOGUE_MODE_CATALOG.map(
    (item) =>
      `<button data-mode="${item.id}" class="mode-pill${item.id === dialogueSelection.mode ? " selected" : ""}" aria-pressed="${item.id === dialogueSelection.mode}">${escapeHtml(item.shortTitle)}</button>`
  ).join("");
  elements.introIntensities.innerHTML = intensityButtons(dialogueSelection.intensity);
  elements.introVoiceA.innerHTML = voiceOptions(voiceSelection.voiceA);
  elements.introVoiceB.innerHTML = voiceOptions(voiceSelection.voiceB);
  renderStateSheetControls();
}

function renderStateSheetControls(): void {
  const intensity = DIALOGUE_INTENSITY_CATALOG.find(
    (item) => item.id === draftSelection.intensity
  )!;
  elements.stateModes.innerHTML = DIALOGUE_MODE_CATALOG.map(
    (item) =>
      `<button data-mode="${item.id}" class="state-mode-card${item.id === draftSelection.mode ? " selected" : ""}" aria-pressed="${item.id === draftSelection.mode}"><b>${escapeHtml(item.title)}</b><span>${escapeHtml(item.description)}</span></button>`
  ).join("");
  elements.stateIntensities.innerHTML = intensityButtons(draftSelection.intensity);
  elements.intensityDescription.textContent = intensity.description;
  elements.stateVoiceA.innerHTML = voiceOptions(draftVoiceSelection.voiceA);
  elements.stateVoiceB.innerHTML = voiceOptions(draftVoiceSelection.voiceB);
  elements.stateVoiceADescription.textContent = getVoicePreset(
    draftVoiceSelection.voiceA
  ).description;
  elements.stateVoiceBDescription.textContent = getVoicePreset(
    draftVoiceSelection.voiceB
  ).description;
  const mode = getDialogueMode(draftSelection.mode);
  const relationshipChanged =
    draftSelection.mode !== dialogueSelection.mode ||
    draftSelection.intensity !== dialogueSelection.intensity;
  const voiceChanged =
    draftVoiceSelection.voiceA !== voiceSelection.voiceA ||
    draftVoiceSelection.voiceB !== voiceSelection.voiceB;
  elements.stateApply.querySelector("span")!.textContent =
    !relationshipChanged && !voiceChanged
      ? "保持现在的关系"
      : relationshipChanged && voiceChanged
        ? `更新关系与演员声线`
        : voiceChanged
          ? "更换演员声线"
          : `切换为 ${mode.shortTitle} · ${intensity.title}`;
}

function intensityButtons(selected: DialogueIntensity): string {
  return DIALOGUE_INTENSITY_CATALOG.map(
    (item) =>
      `<button data-intensity="${item.id}" class="intensity-pill${item.id === selected ? " selected" : ""}" aria-pressed="${item.id === selected}">${escapeHtml(item.title)}</button>`
  ).join("");
}

function voiceOptions(selected: VoicePresetId): string {
  return VOICE_PRESET_CATALOG.map(
    (voice) =>
      `<option value="${voice.id}"${voice.id === selected ? " selected" : ""}>${escapeHtml(voice.genderLabel)} · ${escapeHtml(voice.name)}</option>`
  ).join("");
}

async function retryPlayback(): Promise<void> {
  await retryPreparedPlayback({
    prepared:
      lastFailureCode === "AUDIO_CONTEXT_ACTIVATION_TIMEOUT" &&
      audioContext !== undefined &&
      coordinator !== undefined,
    resumePrepared: resumePreparedPlayback,
    refreshProvider: detectProvider,
    restartPlayback() {
      cleanupRuntime(true);
      return startExperience();
    }
  });
}

async function resumePreparedPlayback(): Promise<void> {
  if (audioContext === undefined || coordinator === undefined) {
    throw new Error("PREPARED_PLAYBACK_NOT_AVAILABLE");
  }
  store.dispatch({ type: "START_REQUESTED" });
  try {
    await withTimeout(
      activateAudioContext(audioContext),
      4_000,
      "AUDIO_CONTEXT_ACTIVATION_TIMEOUT"
    );
    await coordinator.refill();
    const snapshot = coordinator.getSnapshot();
    store.dispatch({
      type: "PLAYBACK_READY",
      bufferSeconds: Math.floor(snapshot.bufferSeconds)
    });
    lastFailureCode = undefined;
  } catch (error) {
    handlePlaybackFailure(error);
  }
}

function cleanupRuntime(stopRemote: boolean): void {
  coordinator?.stop();
  if (stopRemote && activeSource instanceof RemoteBatchSource) {
    void activeSource.stop().catch(() => undefined);
  }
  interfaceQueue?.clear();
  if (interfaceFrame !== undefined) cancelAnimationFrame(interfaceFrame);
  if (healthTimer !== undefined) clearInterval(healthTimer);
  void audioContext?.close().catch(() => undefined);
  coordinator = undefined;
  interfaceQueue = undefined;
  audioContext = undefined;
  activeSource = undefined;
  interfaceFrame = undefined;
  healthTimer = undefined;
}

async function detectProvider(): Promise<void> {
  try {
    const response = await fetch("/api/health", { cache: "no-store" });
    const payload = (await response.json()) as { configured?: boolean };
    providerConfigured = response.ok && payload.configured === true;
  } catch {
    providerConfigured = false;
  }
  const signalCopy = elements.signal.querySelector<HTMLElement>(".signal-copy")!;
  const headphone = app.querySelector<HTMLElement>(".headphone")!;
  signalCopy.textContent = providerConfigured ? "实时生成已就绪" : "实时生成未配置";
  headphone.textContent = providerConfigured
    ? "建议佩戴耳机 · 豆包实时对白与双演员声轨"
    : "需配置方舟文本模型与豆包 TTS 后开始";
}

function handlePlaybackFailure(error: unknown): void {
  const code = error instanceof Error ? error.message : "UNKNOWN_PROVIDER_FAILURE";
  if (store.getState().phase === "error" && lastFailureCode === code) return;
  lastFailureCode = code;
  const audioUnlockRequired = code === "AUDIO_CONTEXT_ACTIVATION_TIMEOUT";
  if (!audioUnlockRequired) cleanupRuntime(true);
  console.error("PLAYBACK_FAILURE", code, error);
  store.dispatch({
    type: "PLAYBACK_FAILED",
    message:
      code === "DOUBAO_API_KEY_NOT_CONFIGURED"
        ? "语音服务尚未配置，请先在服务端加入豆包密钥。"
        : code === "ARK_API_KEY_NOT_CONFIGURED"
          ? "实时对白尚未配置，请先在服务端加入方舟 ARK_API_KEY。"
        : audioUnlockRequired
          ? "音频已经准备好，但浏览器拦截了声音；请点击下方按钮开启声音。"
          : "语音服务暂时没有接上；导演台里保留了故障状态。"
  });
  renderDebugMetrics();
}

function render(state: ReturnType<typeof store.getState>): void {
  const view = selectPlayerView(state);
  elements.experience.dataset.phase = view.phase;
  document.querySelectorAll<HTMLElement>(".actor").forEach((actor) => {
    actor.classList.toggle("active", view.activeSpeakers.includes(actor.dataset.speaker as "A" | "B"));
  });
  const latest = view.subtitles.at(-1);
  const before = view.subtitles.at(-2);
  elements.behavior.textContent = view.statusLabel || view.behavior || phaseLabel(view.phase);
  if (latest) {
    elements.subtitle.querySelector("span")!.textContent = latest.speaker === "A" ? "林默" : "周屿";
    elements.subtitle.querySelector("p")!.textContent = latest.text;
  } else {
    elements.subtitle.querySelector("span")!.textContent = "";
    elements.subtitle.querySelector("p")!.textContent =
      state.phase === "preparing"
        ? `正在把关系转向「${getDialogueMode(dialogueSelection.mode).title}」……`
        : "正在为这场对话留出一点呼吸……";
  }
  elements.previous.textContent = before ? `${before.speaker === "A" ? "林默" : "周屿"}：${before.text}` : "";
  elements.pause.querySelector("span")!.textContent = view.phase === "paused" ? "▶" : "Ⅱ";
  elements.pause.setAttribute("aria-label", view.phase === "paused" ? "继续对话" : "暂停对话");
  elements.pause.hidden = view.phase === "error";
  elements.retry.hidden = view.phase !== "error";
  const audioUnlockRequired = lastFailureCode === "AUDIO_CONTEXT_ACTIVATION_TIMEOUT";
  elements.retry.querySelector("span")!.textContent = audioUnlockRequired
    ? "开启声音"
    : "重新连接";
  elements.retry.setAttribute(
    "aria-label",
    audioUnlockRequired ? "开启声音" : "重新连接语音服务"
  );
  elements.director.classList.toggle("open", state.debugOpen);
  elements.director.setAttribute("aria-hidden", String(!state.debugOpen));
  elements.backdrop.hidden = !state.debugOpen;
  if (state.debugOpen) renderDebugMetrics();
}

function renderDebugMetrics(): void {
  const snapshot = coordinator?.getSnapshot();
  const debug = selectDebugView(store.getState());
  const seconds = snapshot?.bufferSeconds ?? debug.bufferSeconds;
  elements.buffer.innerHTML = `${seconds.toFixed(1)}<em>s</em>`;
  elements.meter.style.width = `${Math.min(100, (seconds / 30) * 100)}%`;
  elements.batches.textContent = String(snapshot?.batchesScheduled ?? 0);
  elements.clock.textContent = `${(audioContext?.currentTime ?? 0).toFixed(3)}s`;
  elements.silence.textContent = debug.silenceKind;
  elements.source.textContent =
    lastFailureCode !== undefined && lastFailureCode !== "AUDIO_CONTEXT_ACTIVATION_TIMEOUT"
      ? `故障 · ${lastFailureCode}`
      : providerConfigured
        ? "Doubao Ark live dialogue → seed-tts-2.0 · dual actor"
        : "realtime providers unavailable";
  elements.timeline.innerHTML = debug.futureEvents
    .slice(0, 8)
    .map((event) => `<li><i class="speaker-${event.speaker.toLowerCase()}">${event.speaker}</i><div><small>+${(event.startMs / 1000).toFixed(1)}s</small><p>${escapeHtml(event.text)}</p></div></li>`)
    .join("");
}

function handleKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "d") {
    event.preventDefault();
    debugTrigger = document.activeElement as HTMLElement;
    store.dispatch({ type: "DEBUG_TOGGLED" });
    if (store.getState().debugOpen) elements.close.focus();
  }
  if (event.key === "Escape" && elements.stateSheet.classList.contains("open")) {
    closeStateSheet();
  } else if (event.key === "Escape" && store.getState().debugOpen) {
    closeDebug();
  }
}

function closeDebug(): void {
  store.dispatch({ type: "DEBUG_CLOSED" });
  debugTrigger?.focus();
}

function beginLongPress(): void {
  longPressTimer = window.setTimeout(() => {
    debugTrigger = elements.signal;
    store.dispatch({ type: "DEBUG_TOGGLED" });
    if (store.getState().debugOpen) elements.close.focus();
  }, 800);
}

function cancelLongPress(): void {
  if (longPressTimer !== undefined) clearTimeout(longPressTimer);
}

function phaseLabel(phase: string): string {
  if (phase === "preparing") return "正在让两个人进入同一个时刻";
  if (phase === "paused") return "这一刻被暂时留住";
  if (phase === "stopped") return "旁听已经结束";
  return "对话仍在继续";
}

function behaviorFor(text: string): string {
  if (text.includes("等等") || text.includes("只是什么") || text.includes("那你呢")) return "抢在对方说完之前";
  if (text.includes("……") || text.includes("只是")) return "话到嘴边，又停了一下";
  if (text.length <= 4) return "回答得太快";
  return "没有移开视线";
}

function escapeHtml(value: string): string {
  const node = document.createElement("span");
  node.textContent = value;
  return node.innerHTML;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function withTimeout<T>(promise: Promise<T>, milliseconds: number, code: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(code)), milliseconds);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}
