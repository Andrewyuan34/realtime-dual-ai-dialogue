import type { DialogueSelection } from "../domain/dialogue-settings.js";
import type {
  DialogueExchangeGenerator,
  DialogueHistoryLine,
  DialogueStreamSummary
} from "./dynamic-dialogue-generator.js";
import type { ScriptBatch } from "./live-batch-assembler.js";

const MAX_HISTORY_LINES = 24;

export class StreamingDialogueDirector {
  private batchIndex = 0;
  private history: DialogueHistoryLine[] = [];
  private unresolvedTension = "";
  private active:
    | AsyncGenerator<ScriptBatch, DialogueStreamSummary, void>
    | undefined;
  private activeYielded = false;

  constructor(
    private readonly generator: DialogueExchangeGenerator,
    private readonly selection: DialogueSelection
  ) {}

  async next(): Promise<ScriptBatch> {
    while (true) {
      if (this.active === undefined) {
        this.active = this.generator.streamExchanges({
          batchIndex: this.batchIndex,
          selection: this.selection,
          history: [...this.history],
          unresolvedTension: this.unresolvedTension
        });
        this.activeYielded = false;
      }

      const result = await this.active.next();
      if (!result.done) {
        this.activeYielded = true;
        this.remember(result.value);
        return result.value;
      }

      if (!this.activeYielded) throw new Error("AI_DIALOGUE_EMPTY_STREAM");
      this.unresolvedTension = result.value.unresolvedTension;
      this.batchIndex += 1;
      this.active = undefined;
    }
  }

  private remember(batch: ScriptBatch): void {
    this.history = [
      ...this.history,
      ...batch.events
        .filter((event) => event.kind === "speak")
        .map((event) => ({
          speaker: event.speaker,
          text: event.text,
          primaryEmotion: event.primaryEmotion
        }))
    ].slice(-MAX_HISTORY_LINES);
  }
}
