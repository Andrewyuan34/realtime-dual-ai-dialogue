import type { ScriptBatch } from "./live-batch-assembler.js";

const SPEECH_PER_GENERATION = 8;
const SPEECH_PER_PLAYABLE_BATCH = 2;

export function splitIntoExchangeBatches(source: ScriptBatch): ScriptBatch[] {
  const speechCount = source.events.filter((event) => event.kind === "speak").length;
  if (speechCount !== SPEECH_PER_GENERATION) {
    throw new Error("AI_DIALOGUE_EXCHANGE_COUNT_INVALID");
  }

  const eventGroups: ScriptBatch["events"][] = [];
  let current: ScriptBatch["events"] = [];
  let currentSpeechCount = 0;

  for (const event of source.events) {
    if (event.kind === "speak" && currentSpeechCount === SPEECH_PER_PLAYABLE_BATCH) {
      eventGroups.push(current);
      current = [];
      currentSpeechCount = 0;
    }
    current.push(event);
    if (event.kind === "speak") currentSpeechCount += 1;
  }
  if (current.length > 0) eventGroups.push(current);

  return eventGroups.map((events, index) => ({
    batchId: source.batchId + "-part-" + (index + 1),
    events
  }));
}
