/** Сколько раз подряд доска сама пытается вернуть связь. После этого — только перезагрузка страницы или ручная кнопка. */
export const MAX_RECONNECT_ATTEMPTS = 5;
const BASE_DELAY_MS = 2000;
const MAX_DELAY_MS = 30_000;
/** Связь считается восстановленной, если продержалась столько без нового обрыва: счётчик попыток тогда обнуляется. */
const STABLE_AFTER_MS = 20_000;

/** Пауза перед попыткой `attempt` (с 1): 2, 4, 8, 16, 30 с. Разброс ±20 % не даёт двум участникам заходить одновременно. */
export function reconnectDelay(attempt: number, random: () => number = Math.random) {
  const base = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** (Math.max(1, attempt) - 1));
  return Math.round(base * (0.8 + random() * 0.4));
}

export type ReconnectWait = { attempt: number; max: number; delayMs: number };

/**
 * Ограниченные экспоненциальные повторы. Не знает ни про WebSocket, ни про WebRTC:
 * `schedule()` зовут при непреднамеренном обрыве, `run` выполняет подключение.
 */
export class Reconnector {
  attempts = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stable: ReturnType<typeof setTimeout> | null = null;
  private readonly options: { run: () => void; waiting: (wait: ReconnectWait) => void; exhausted: () => void; random?: () => number };

  constructor(options: { run: () => void; waiting: (wait: ReconnectWait) => void; exhausted: () => void; random?: () => number }) {
    this.options = options;
  }

  get pending() { return this.timer !== null; }

  /** Планирует следующую попытку. `false` — лимит исчерпан (уже вызван `exhausted`). */
  schedule(): boolean {
    this.suspect();
    if (this.timer) return true;
    if (this.attempts >= MAX_RECONNECT_ATTEMPTS) { this.options.exhausted(); return false; }
    const attempt = ++this.attempts;
    const delayMs = reconnectDelay(attempt, this.options.random);
    this.options.waiting({ attempt, max: MAX_RECONNECT_ATTEMPTS, delayMs });
    this.timer = setTimeout(() => { this.timer = null; this.options.run(); }, delayMs);
    return true;
  }

  /** Связь установлена: если она не оборвётся за `STABLE_AFTER_MS`, счётчик попыток сбросится. */
  healthy() {
    this.suspect();
    this.stable = setTimeout(() => { this.stable = null; this.attempts = 0; }, STABLE_AFTER_MS);
  }

  /** Связь ещё не подтверждена (или снова под сомнением): отложенный сброс счётчика отменяется. */
  suspect() {
    if (this.stable) clearTimeout(this.stable);
    this.stable = null;
  }

  /** Останавливает отложенную попытку, счётчик сохраняется. */
  cancel() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.suspect();
  }

  /** Ручное действие пользователя: попытки начинаются заново. */
  reset() {
    this.cancel();
    this.attempts = 0;
  }
}

/** Русская подпись для статуса: «через 8 с · попытка 3 из 5». */
export function describeWait({ attempt, max, delayMs }: ReconnectWait) {
  return `Переподключаемся через ${Math.max(1, Math.round(delayMs / 1000))} с · попытка ${attempt} из ${max}.`;
}
