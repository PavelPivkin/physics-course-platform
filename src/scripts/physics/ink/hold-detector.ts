// Определяет «удержание»: перо прижато и почти не двигается заданное время.
// Дрожание руки в пределах допуска не сбрасывает таймер, заметный сдвиг — сбрасывает.

export type HoldTimers = {
  set: (callback: () => void, delayMs: number) => unknown;
  clear: (handle: unknown) => void;
};

const BROWSER_TIMERS: HoldTimers = {
  set: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clear: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export class HoldDetector {
  private readonly delayMs: number;
  private readonly tolerance: number;
  private readonly onHold: () => void;
  private readonly timers: HoldTimers;
  private anchor: { x: number; y: number } | null = null;
  private handle: unknown = null;

  /** `tolerance` — допустимое смещение в экранных пикселях. */
  constructor(delayMs: number, tolerance: number, onHold: () => void, timers: HoldTimers = BROWSER_TIMERS) {
    this.delayMs = delayMs;
    this.tolerance = tolerance;
    this.onHold = onHold;
    this.timers = timers;
  }

  start(x: number, y: number) {
    this.anchor = { x, y };
    this.arm();
  }

  move(x: number, y: number) {
    if (!this.anchor) return;
    if (Math.hypot(x - this.anchor.x, y - this.anchor.y) <= this.tolerance) return;
    this.anchor = { x, y };
    this.arm();
  }

  stop() {
    this.anchor = null;
    this.disarm();
  }

  private arm() {
    this.disarm();
    this.handle = this.timers.set(() => {
      this.handle = null;
      this.onHold();
    }, this.delayMs);
  }

  private disarm() {
    if (this.handle === null) return;
    this.timers.clear(this.handle);
    this.handle = null;
  }
}
