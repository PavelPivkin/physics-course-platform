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

export interface MicMeter {
  stream: MediaStream;
  stop(): void;
}

/**
 * Запрашивает микрофон и сообщает уровень громкости ~20 раз в секунду.
 * Бросает ошибку, если доступ не дан или микрофон недоступен.
 */
export async function startMicMeter(onLevel: (level: number) => void): Promise<MicMeter> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }, video: false });
  let context: AudioContext | null = null;
  try {
    const AudioContextClass = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    context = new AudioContextClass();
    await context.resume();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const timer = window.setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      onLevel(rmsLevel(samples));
    }, 50);
    return {
      stream,
      stop() {
        window.clearInterval(timer);
        stream.getTracks().forEach((track) => track.stop());
        void context?.close();
      },
    };
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    void context?.close();
    throw error;
  }
}
