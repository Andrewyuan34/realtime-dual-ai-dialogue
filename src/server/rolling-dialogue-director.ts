import type { DialogueSelection } from "../domain/dialogue-settings.js";
import type {
  DialogueBatchGenerator,
  DialogueHistoryLine
} from "./dynamic-dialogue-generator.js";
import type { ScriptBatch } from "./live-batch-assembler.js";

const MAX_HISTORY_LINES = 24;

export class RollingDialogueDirector {
  private batchIndex = 0;
  private history: DialogueHistoryLine[] = [];
  private unresolvedTension = "";

  constructor(
    private readonly generator: DialogueBatchGenerator,
    private readonly selection: DialogueSelection
  ) {}

  async next(): Promise<ScriptBatch> {
    const result = await this.generator.generate({
      batchIndex: this.batchIndex,
      selection: this.selection,
      history: [...this.history],
      unresolvedTension: this.unresolvedTension
    });

    this.batchIndex += 1;
    this.unresolvedTension = result.unresolvedTension;
    this.history = [
      ...this.history,
      ...result.batch.events
        .filter((event) => event.kind === "speak")
        .map((event) => ({
          speaker: event.speaker,
          text: event.text,
          primaryEmotion: event.primaryEmotion
        }))
    ].slice(-MAX_HISTORY_LINES);

    return result.batch;
  }
}
