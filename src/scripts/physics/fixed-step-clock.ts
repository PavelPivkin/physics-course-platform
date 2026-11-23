export const PHYSICS_STEP_MS = 1000 / 60;

export class FixedStepClock {
  private accumulatorMs = 0;
  private previousTime: number | null = null;
  private readonly maxStepsPerFrame: number;

  constructor(maxStepsPerFrame = 5) {
    this.maxStepsPerFrame = maxStepsPerFrame;
  }

  reset(now?: number) {
    this.accumulatorMs = 0;
    this.previousTime = Number.isFinite(now) ? now as number : null;
  }

  consume(now: number, speed = 1) {
    if (!Number.isFinite(now)) return 0;
    if (this.previousTime === null) {
      this.previousTime = now;
      return 0;
    }
    const elapsed = Math.min(250, Math.max(0, now - this.previousTime));
    this.previousTime = now;
    const normalizedSpeed = Number.isFinite(speed) ? Math.min(2, Math.max(0.25, speed)) : 1;
    this.accumulatorMs += elapsed * normalizedSpeed;
    const available = Math.floor((this.accumulatorMs + 1e-9) / PHYSICS_STEP_MS);
    const steps = Math.min(available, this.maxStepsPerFrame);
    this.accumulatorMs -= steps * PHYSICS_STEP_MS;
    if (available > this.maxStepsPerFrame) this.accumulatorMs = 0;
    return steps;
  }
}
