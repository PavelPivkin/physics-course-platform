/** Настройки микрофона участника. Хранятся только в браузере; одни и те же для P2P и групп. */

export type NoiseMode = "off" | "standard" | "strong";

export interface AudioSettings {
  /** `off` — только браузерная обработка; `standard` — порог по уровню; `strong` — нейросеть RNNoise + порог. */
  noiseMode: NoiseMode;
  /** Ручной порог открытия, дБ. `null` — автоматический. */
  sensitivityDb: number | null;
  /** Микрофон работает, только пока удерживается клавиша или кнопка. */
  pushToTalk: boolean;
  /** Идентификатор устройства ввода; пусто — по умолчанию. */
  deviceId: string;
}

export const AUDIO_SETTINGS_KEY = "physics-board-audio";

export function defaultNoiseMode(hardwareConcurrency?: number, deviceMemory?: number): NoiseMode {
  const weak = (hardwareConcurrency !== undefined && hardwareConcurrency <= 4) || (deviceMemory !== undefined && deviceMemory <= 2);
  return weak ? "standard" : "strong";
}

export function defaultAudioSettings(): AudioSettings {
  const nav = typeof navigator === "undefined" ? undefined : (navigator as Navigator & { deviceMemory?: number });
  return { noiseMode: defaultNoiseMode(nav?.hardwareConcurrency, nav?.deviceMemory), sensitivityDb: null, pushToTalk: false, deviceId: "" };
}

/** Чужие и устаревшие значения не доверяем: берём только известные поля допустимого вида. */
export function normalizeAudioSettings(raw: unknown, base: AudioSettings = defaultAudioSettings()): AudioSettings {
  if (!raw || typeof raw !== "object") return base;
  const value = raw as Record<string, unknown>;
  const modes: NoiseMode[] = ["off", "standard", "strong"];
  return {
    noiseMode: modes.includes(value.noiseMode as NoiseMode) ? (value.noiseMode as NoiseMode) : base.noiseMode,
    sensitivityDb: typeof value.sensitivityDb === "number" && Number.isFinite(value.sensitivityDb) ? Math.max(-80, Math.min(-10, value.sensitivityDb)) : null,
    pushToTalk: value.pushToTalk === true,
    deviceId: typeof value.deviceId === "string" && /^[\w-]{0,200}$/.test(value.deviceId) ? value.deviceId : "",
  };
}

export function loadAudioSettings(storage: Pick<Storage, "getItem"> | undefined = typeof localStorage === "undefined" ? undefined : localStorage): AudioSettings {
  try {
    const raw = storage?.getItem(AUDIO_SETTINGS_KEY);
    return normalizeAudioSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return defaultAudioSettings();
  }
}

export function saveAudioSettings(settings: AudioSettings, storage: Pick<Storage, "setItem"> | undefined = typeof localStorage === "undefined" ? undefined : localStorage) {
  try { storage?.setItem(AUDIO_SETTINGS_KEY, JSON.stringify(settings)); } catch { /* приватный режим: настройки живут до перезагрузки */ }
}
