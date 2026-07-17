export interface ClockLike {
  readonly currentTime: number;
}

export interface TimedValue<T> {
  at: number;
  value: T;
}

export class AudioClockEventQueue<T> {
  private pending: TimedValue<T>[] = [];

  constructor(
    private readonly clock: ClockLike,
    private readonly emit: (value: T) => void
  ) {}

  enqueue(events: readonly TimedValue<T>[]): void {
    this.pending.push(...events);
    this.pending.sort((left, right) => left.at - right.at);
  }

  tick(): void {
    while (this.pending[0] !== undefined && this.pending[0].at <= this.clock.currentTime) {
      this.emit(this.pending.shift()!.value);
    }
  }

  clear(): void {
    this.pending = [];
  }
}
