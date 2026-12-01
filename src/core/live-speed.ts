/** Width of the "keys per second" window shown while typing. */
export const LIVE_SPEED_WINDOW_MS = 1000;

/**
 * Real-time keystrokes per second: the number of keys pressed during the most
 * recent second (mistakes included, matching the daily "打鍵数"). The value
 * decays to 0 on its own when typing stops; `peak` is the best second so far.
 */
export class LiveSpeed {
  private times: number[] = [];
  private best = 0;
  constructor(private readonly windowMs = LIVE_SPEED_WINDOW_MS) {}

  record(at: number): void {
    // Keys arrive in order; a clock step backwards starts a fresh window.
    if (this.times.length && at < this.times[this.times.length - 1]) this.times = [];
    this.times.push(at);
    this.best = Math.max(this.best, this.rate(at));
  }

  /** Keys per second at `now`. */
  rate(now: number): number {
    const from = now - this.windowMs;
    let drop = 0;
    while (drop < this.times.length && this.times[drop] <= from) drop++;
    if (drop) this.times.splice(0, drop);
    return this.times.filter(at => at <= now).length * 1000 / this.windowMs;
  }

  get peak(): number { return this.best; }

  reset(): void { this.times = []; this.best = 0; }
}
