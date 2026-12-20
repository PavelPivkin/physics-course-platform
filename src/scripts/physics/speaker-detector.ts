import { levelToDb, type GateState, type NoiseGate } from "./noise-gate-core.ts";

/**
 * Определение «говорит ли участник» по уровню звука с микрофона.
 * Один поток используется для подсветки аватара и голосовой связи WebRTC; записи нет.
 */

export interface SpeakingDetectorOptions {
  /** Уровень (0..1), с которого считаем, что человек заговорил. */
  onLevel?: number;
  /** Уровень, ниже которого считаем паузой (гистерезис, чтобы подсветка не мерцала). */
  offLevel?: number;
  /** Сколько миллисекунд удерживать подсветку после последнего громкого звука. */
  holdMs?: number;
}

export interface SpeakingDetector {
  /** Передайте очередной замер; возвращает, говорит ли участник сейчас. */
  update(level: number, now: number): boolean;
  reset(): void;
}

export function createSpeakingDetector(options: SpeakingDetectorOptions = {}): SpeakingDetector {
  const onLevel = options.onLevel ?? 0.05;
  const offLevel = options.offLevel ?? 0.03;
  const holdMs = options.holdMs ?? 400;
  let speaking = false;
  let lastLoud = 0;
  return {
    update(level, now) {
      if (level >= (speaking ? offLevel : onLevel)) lastLoud = now;
      speaking = level >= onLevel || (speaking && now - lastLoud <= holdMs);
      return speaking;
    },
    reset() {
      speaking = false;
      lastLoud = 0;
    },
  };
}

/** Среднеквадратичная громкость 8-битного временного ряда AnalyserNode (0..1). */
export function rmsLevel(samples: ArrayLike<number>): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const centered = (samples[index] - 128) / 128;
    sum += centered * centered;
  }
  return Math.sqrt(sum / samples.length);
}

/** Среднеквадратичная громкость float-ряда AnalyserNode (-1..1) → 0..1. Точнее 8-битного: виден тихий фон. */
export function rmsLevelFloat(samples: ArrayLike<number>): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (let index = 0; index < samples.length; index += 1) sum += samples[index] * samples[index];
  return Math.sqrt(sum / samples.length);
}

export interface MicMeter {
  /** Поток для WebRTC. Пока шумовой порог закрыт, его дорожка отключена и передаёт тишину. */
  stream: MediaStream;
  stop(): void;
  /** Текущее состояние порога; `null`, если порог не используется. */
  gateState(): GateState | null;
  /** Принудительно закрыть канал (режим «говорить по кнопке»). */
  setMuted(muted: boolean): void;
}

export interface MicMeterOptions {
  /** Шумовой порог по уровню. Без него поток передаётся как есть. */
  gate?: NoiseGate | null;
  /** Устройство ввода (пусто — по умолчанию). */
  deviceId?: string;
  /** Состояние порога после каждого замера. */
  onGate?: (state: GateState) => void;
}

/**
 * Запрашивает микрофон и сообщает уровень (0..1) и признак «канал открыт» около 50 раз в секунду.
 * Бросает ошибку, если доступ не дан или микрофон недоступен.
 *
 * Автоусиление (`autoGainControl`) выключено намеренно: оно поднимает громкость тихой далёкой речи,
 * когда человек молчит, и именно поэтому слышно соседнюю комнату. Эхо- и шумоподавление браузера остаются.
 * Измеряем клон потока: отключённая дорожка передаёт тишину, и по ней порог никогда не открылся бы.
 */
export async function startMicMeter(onLevel: (level: number, gateOpen: boolean) => void, options: MicMeterOptions = {}): Promise<MicMeter> {
  const audio: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: false, channelCount: 1 };
  if (options.deviceId) audio.deviceId = { exact: options.deviceId };
  const stream = await navigator.mediaDevices.getUserMedia({ audio, video: false });
  const gate = options.gate ?? null;
  const analysisStream = gate && typeof stream.clone === "function" ? stream.clone() : stream;
  let context: AudioContext | null = null;
  const stopAll = () => {
    stream.getTracks().forEach((track) => track.stop());
    if (analysisStream !== stream) analysisStream.getTracks().forEach((track) => track.stop());
    void context?.close();
  };
  try {
    const AudioContextClass = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    context = new AudioContextClass();
    await context.resume();
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    context.createMediaStreamSource(analysisStream).connect(analyser);
    const bytes = new Uint8Array(analyser.fftSize);
    const floats = typeof analyser.getFloatTimeDomainData === "function" ? new Float32Array(analyser.fftSize) : null;
    let muted = false;
    let open = true;
    const setEnabled = (enabled: boolean) => { const want = enabled && !muted; stream.getAudioTracks?.().forEach((track) => { if (track.enabled !== want) track.enabled = want; }); };
    const timer = window.setInterval(() => {
      let level: number;
      if (floats) { analyser.getFloatTimeDomainData(floats); level = rmsLevelFloat(floats); }
      else { analyser.getByteTimeDomainData(bytes); level = rmsLevel(bytes); }
      if (gate) {
        const state = gate.update(levelToDb(level), performance.now());
        if (state.open !== open) { open = state.open; setEnabled(open); }
        options.onGate?.(state);
      }
      onLevel(level, open && !muted);
    }, 20);
    return {
      stream,
      gateState: () => gate?.state() ?? null,
      setMuted(next) { muted = next; setEnabled(open); },
      stop() {
        window.clearInterval(timer);
        stopAll();
      },
    };
  } catch (error) {
    stopAll();
    throw error;
  }
}
