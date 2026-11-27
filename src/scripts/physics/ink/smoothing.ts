// Сглаживание рукописного штриха, уровни 0-5.
//
// Живая часть (на каждый pointermove): фильтр One Euro + «поводок» (string stabilizer).
// Финальная часть (при отпускании пера): прореживание, упрощение Рамера-Дугласа-Пекера
// и срезание углов Чайкина. Все допуски заданы в экранных пикселях и пересчитываются
// в мировые через масштаб камеры, поэтому штрих выглядит одинаково при любом зуме.

export type InkPoint = { x: number; y: number; p: number; t: number };

export const MIN_INK_SMOOTHING = 0;
export const MAX_INK_SMOOTHING = 5;
export const DEFAULT_INK_SMOOTHING = 3;

export type SmoothingProfile = {
  /** Минимальная частота среза One Euro, Гц. null — фильтр выключен. */
  minCutoff: number | null;
  /** Рост частоты среза со скоростью пера. */
  beta: number;
  /** Радиус «поводка» в экранных пикселях. 0 — выключен. */
  leash: number;
  /** Допуск упрощения в экранных пикселях. 0 — без упрощения. */
  simplify: number;
  /** Число итераций срезания углов. */
  chaikin: number;
  /** Натяжение сплайна при отрисовке, 0..1. */
  tension: number;
};

const PROFILES: readonly SmoothingProfile[] = [
  { minCutoff: null, beta: 0, leash: 0, simplify: 0, chaikin: 0, tension: 0 },
  { minCutoff: 4, beta: .05, leash: 0, simplify: .25, chaikin: 0, tension: .15 },
  { minCutoff: 2, beta: .02, leash: 0, simplify: .45, chaikin: 0, tension: .25 },
  { minCutoff: 1.2, beta: .01, leash: 0, simplify: .75, chaikin: 1, tension: .35 },
  { minCutoff: .6, beta: .005, leash: 4, simplify: 1.1, chaikin: 1, tension: .4 },
  { minCutoff: .35, beta: .003, leash: 8, simplify: 1.6, chaikin: 2, tension: .45 },
];

export function normalizeInkSmoothing(value: unknown) {
  const numeric = typeof value === "number" && Number.isFinite(value) ? value : DEFAULT_INK_SMOOTHING;
  return Math.min(MAX_INK_SMOOTHING, Math.max(MIN_INK_SMOOTHING, Math.round(numeric)));
}

export function smoothingProfile(level: number): SmoothingProfile {
  return PROFILES[normalizeInkSmoothing(level)];
}

const smoothingFactor = (cutoff: number, dt: number) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
};

class OneEuro {
  private x: number | null = null;
  private dx = 0;

  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly derivativeCutoff: number;

  constructor(minCutoff: number, beta: number, derivativeCutoff = 1) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.derivativeCutoff = derivativeCutoff;
  }

  filter(value: number, dt: number) {
    if (this.x === null) {
      this.x = value;
      return value;
    }
    const rawDerivative = (value - this.x) / dt;
    const derivativeAlpha = smoothingFactor(this.derivativeCutoff, dt);
    this.dx += derivativeAlpha * (rawDerivative - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    const alpha = smoothingFactor(cutoff, dt);
    this.x += alpha * (value - this.x);
    return this.x;
  }
}

/**
 * Инкрементальный стабилизатор для живого штриха.
 * `scale` — сколько экранных пикселей в одной мировой единице (масштаб камеры).
 */
export class StrokeStabilizer {
  private readonly profile: SmoothingProfile;
  private readonly fx: OneEuro | null;
  private readonly fy: OneEuro | null;
  private readonly scale: number;
  private lastT: number | null = null;
  private brush: { x: number; y: number } | null = null;
  private pressure = .5;
  private target: InkPoint | null = null;

  constructor(level: number, scale = 1) {
    this.scale = scale;
    this.profile = smoothingProfile(level);
    const cutoff = this.profile.minCutoff;
    this.fx = cutoff === null ? null : new OneEuro(cutoff, this.profile.beta);
    this.fy = cutoff === null ? null : new OneEuro(cutoff, this.profile.beta);
  }

  push(point: InkPoint): InkPoint {
    const scale = Math.max(this.scale, .001);
    let x = point.x, y = point.y;
    if (this.fx && this.fy) {
      const dt = this.lastT === null ? 1 / 60 : Math.min(.1, Math.max(.001, (point.t - this.lastT) / 1000));
      // Фильтруем в экранных координатах: скорость и частота среза не зависят от зума.
      x = this.fx.filter(x * scale, dt) / scale;
      y = this.fy.filter(y * scale, dt) / scale;
    }
    this.lastT = point.t;
    this.pressure += .45 * (point.p - this.pressure);
    this.target = { x, y, p: this.pressure, t: point.t };
    const radius = this.profile.leash / scale;
    if (!radius) return { ...this.target };
    if (!this.brush) {
      this.brush = { x, y };
    } else {
      const distance = Math.hypot(x - this.brush.x, y - this.brush.y);
      if (distance > radius) {
        const move = (distance - radius) / distance;
        this.brush = { x: this.brush.x + (x - this.brush.x) * move, y: this.brush.y + (y - this.brush.y) * move };
      }
    }
    return { x: this.brush.x, y: this.brush.y, p: this.pressure, t: point.t };
  }

  /** Последняя сглаженная цель пера, без отставания «поводка». */
  finalTarget() {
    return this.target ? { ...this.target } : null;
  }
}

export function simplifyPath<T extends { x: number; y: number }>(points: T[], tolerance: number): T[] {
  if (points.length < 3 || tolerance <= 0) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length) {
    const [start, end] = stack.pop()!;
    let maxDistance = 0, index = -1;
    const a = points[start], b = points[end];
    const dx = b.x - a.x, dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    for (let i = start + 1; i < end; i++) {
      const p = points[i];
      const t = lengthSquared ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared)) : 0;
      const distance = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
      if (distance > maxDistance) { maxDistance = distance; index = i; }
    }
    if (index !== -1 && maxDistance > tolerance) {
      keep[index] = 1;
      stack.push([start, index], [index, end]);
    }
  }
  return points.filter((_, index) => keep[index] === 1);
}

export function chaikin<T extends { x: number; y: number; p: number; t: number }>(points: T[], iterations: number): T[] {
  let current = points;
  for (let iteration = 0; iteration < iterations && current.length > 2; iteration++) {
    const next: T[] = [current[0]];
    for (let index = 0; index < current.length - 1; index++) {
      const a = current[index], b = current[index + 1];
      const mix = (from: number, to: number, weight: number) => from * (1 - weight) + to * weight;
      next.push(
        { ...a, x: mix(a.x, b.x, .25), y: mix(a.y, b.y, .25), p: mix(a.p, b.p, .25), t: mix(a.t, b.t, .25) },
        { ...a, x: mix(a.x, b.x, .75), y: mix(a.y, b.y, .75), p: mix(a.p, b.p, .75), t: mix(a.t, b.t, .75) },
      );
    }
    next.push(current[current.length - 1]);
    current = next;
  }
  return current;
}

/** Удаляет точки ближе `minDistance` к предыдущей; концы сохраняются. */
export function thinPoints<T extends { x: number; y: number }>(points: T[], minDistance: number): T[] {
  if (points.length < 3 || minDistance <= 0) return points;
  const result: T[] = [points[0]];
  for (let index = 1; index < points.length - 1; index++) {
    const previous = result[result.length - 1];
    if (Math.hypot(points[index].x - previous.x, points[index].y - previous.y) >= minDistance) result.push(points[index]);
  }
  result.push(points[points.length - 1]);
  return result;
}

/**
 * Финальная обработка штриха при отпускании пера.
 * `points` — уже прошедшие живой стабилизатор точки; `scale` — масштаб камеры.
 */
export function finalizeStroke(points: InkPoint[], level: number, scale = 1): InkPoint[] {
  const profile = smoothingProfile(level);
  if (points.length < 3) return points;
  const worldPerScreen = 1 / Math.max(scale, .001);
  let result = thinPoints(points, .6 * worldPerScreen);
  result = simplifyPath(result, profile.simplify * worldPerScreen);
  if (profile.chaikin > 0 && result.length > 2) result = chaikin(result, profile.chaikin);
  return result;
}

/** Применяет уровень к уже сохранённому сырому штриху (для пересчёта при смене уровня). */
export function smoothStrokePoints(points: InkPoint[], level: number, scale = 1): InkPoint[] {
  const stabilizer = new StrokeStabilizer(level, scale);
  const live = points.map((point) => stabilizer.push(point));
  // В конце штрих всегда доходит до реальной точки отпускания пера, без отставания фильтров.
  const last = points[points.length - 1];
  if (last && live.length) live.push({ ...last });
  return finalizeStroke(live, level, scale);
}
