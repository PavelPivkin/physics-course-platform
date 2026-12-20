/**
 * Шумовой порог (gate) по уровню сигнала. Чистая логика без Web Audio: её используют и запасной
 * путь на основном потоке (`track.enabled`), и AudioWorklet.
 *
 * Зачем нужен уровень, а не только шумоподавление: нейросеть и браузерный `noiseSuppression`
 * убирают шум, но речь из соседней комнаты остаётся речью. Она заметно тише голоса у микрофона,
 * поэтому её отсекает порог: открываем канал, только когда сигнал выше шумового пола на запас.
 */

export interface GateOptions {
  /** Запас над шумовым полом для открытия, дБ. */
  openMarginDb?: number;
  /** Насколько ниже порога открытия канал закрывается (гистерезис), дБ. */
  closeMarginDb?: number;
  /** Сколько держать канал открытым после последнего громкого звука, мс. */
  holdMs?: number;
  /** Абсолютный минимум порога открытия, дБ от полной шкалы: тише — всегда считается фоном. */
  minOpenDb?: number;
  /** Ручной порог открытия, дБ. `null` — порог адаптивный. */
  manualOpenDb?: number | null;
}

export interface GateState {
  open: boolean;
  /** Текущий порог открытия, дБ. */
  openDb: number;
  /** Текущий порог закрытия, дБ. */
  closeDb: number;
  /** Оценка шумового пола, дБ. */
  floorDb: number;
}

export const DEFAULT_GATE: Required<Omit<GateOptions, "manualOpenDb">> & { manualOpenDb: number | null } = {
  openMarginDb: 12,
  closeMarginDb: 6,
  holdMs: 250,
  minOpenDb: -45,
  manualOpenDb: null,
};

const SILENCE_DB = -100;
const INITIAL_FLOOR_DB = -60;

/** Среднеквадратичный уровень (0..1) в децибелах от полной шкалы. */
export function levelToDb(level: number): number {
  if (!Number.isFinite(level) || level <= 0) return SILENCE_DB;
  return Math.max(SILENCE_DB, 20 * Math.log10(level));
}

export interface NoiseGate {
  /** Очередной замер уровня (дБ) в момент `now` (мс). */
  update(levelDb: number, now: number): GateState;
  state(): GateState;
  /** Задать или сбросить ручной порог (`null` — снова адаптивный). */
  setManual(openDb: number | null): void;
  reset(): void;
}

export function createNoiseGate(options: GateOptions = {}): NoiseGate {
  const config = { ...DEFAULT_GATE, ...options, manualOpenDb: options.manualOpenDb ?? null };
  let floorDb = INITIAL_FLOOR_DB;
  let open = false;
  let lastLoud = 0;
  let manual: number | null = config.manualOpenDb;
  let lastAt: number | null = null;

  const thresholds = () => {
    const openDb = manual ?? Math.max(config.minOpenDb, floorDb + config.openMarginDb);
    return { openDb, closeDb: openDb - config.closeMarginDb };
  };
  const snapshot = (): GateState => ({ open, floorDb, ...thresholds() });

  return {
    update(levelDb, now) {
      const { openDb, closeDb } = thresholds();
      const dtSec = lastAt === null ? 0 : Math.max(0, Math.min(1, (now - lastAt) / 1000));
      lastAt = now;
      if (levelDb >= (open ? closeDb : openDb)) lastLoud = now;
      const next = levelDb >= openDb || (open && now - lastLoud <= config.holdMs);
      // Пол: вниз — быстро; вверх при закрытом канале — медленно, а при открытом — не быстрее 1 дБ/с.
      // Так собственная речь его почти не поднимает, а постоянный гул (даже если он сразу открыл канал)
      // за несколько секунд становится «фоном», и канал не залипает открытым.
      if (levelDb < floorDb) floorDb += (Math.max(-80, levelDb) - floorDb) * 0.2;
      else if (!next) floorDb += (levelDb - floorDb) * 0.02;
      else floorDb = Math.min(levelDb, floorDb + dtSec);
      open = next;
      return snapshot();
    },
    state: snapshot,
    setManual(openDb) { manual = openDb === null || !Number.isFinite(openDb) ? null : Math.max(-80, Math.min(-10, openDb)); },
    reset() { floorDb = INITIAL_FLOOR_DB; open = false; lastLoud = 0; lastAt = null; },
  };
}

/**
 * Порог по калибровке: человек молчит пару секунд, берём верхний процентиль уровней и
 * добавляем запас. Возвращает порог открытия в дБ либо `null`, если замеров слишком мало.
 */
export function calibrationThreshold(levelsDb: readonly number[], marginDb = 10): number | null {
  const sample = levelsDb.filter(Number.isFinite);
  if (sample.length < 20) return null;
  const sorted = [...sample].sort((a, b) => a - b);
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  return Math.max(-80, Math.min(-10, p95 + marginDb));
}

/** Коэффициент усиления для плавного открытия и закрытия без щелчков (используется в AudioWorklet). */
export function smoothGain(current: number, target: number, frameMs: number, attackMs = 8, releaseMs = 120): number {
  const constant = target > current ? attackMs : releaseMs;
  const k = 1 - Math.exp(-frameMs / constant);
  return current + (target - current) * k;
}
