import { calibrationThreshold, createNoiseGate, levelToDb, type GateState } from "./noise-gate-core.ts";
import { startMicMeter } from "./speaker-detector.ts";
import type { AudioSettings, NoiseMode } from "./audio-settings.ts";

/**
 * Микрофон: захват → фильтр низких частот → нейросеть RNNoise → адаптивный порог → поток для WebRTC.
 * Один и тот же для P2P и для групп. Всё работает в браузере участника, серверу звук не достаётся.
 *
 * Уровни защиты (каждый следующий — запасной для предыдущего):
 *  - `rnnoise`      — RNNoise (WASM в AudioWorklet) + порог в AudioWorklet;
 *  - `gate-worklet` — только порог в AudioWorklet;
 *  - `gate-main`    — порог на основном потоке (отключает дорожку: `track.enabled`);
 *  - `plain`        — как есть, с браузерным шумоподавлением (режим «выкл»).
 */
export type PipelineKind = "rnnoise" | "gate-worklet" | "gate-main" | "plain";

export interface MicPipeline {
  /** Поток для WebRTC. */
  stream: MediaStream;
  kind: PipelineKind;
  /** Почему выбран запасной уровень, если выбран. */
  fallback: string | null;
  stop(): void;
  gateState(): GateState | null;
  /** Ручной порог открытия, дБ; `null` — автоматический. */
  setSensitivity(db: number | null): void;
  /** Принудительно закрыть канал («говорить по кнопке»). */
  setMuted(muted: boolean): void;
  /** Замерить фоновый шум и вернуть рекомендуемый порог (дБ) либо `null`, если замеров мало. */
  calibrate(durationMs?: number): Promise<number | null>;
}

export interface MicPipelineOptions {
  settings: AudioSettings;
  /** Уровень (0..1) и признак «канал открыт» около 50 раз в секунду. */
  onLevel: (level: number, open: boolean) => void;
  /** Микрофон или звуковой контекст остановились сами (отключили устройство, прервали системой). */
  onLost?: (reason: string) => void;
}

export interface Capabilities { audioWorklet: boolean; wasm: boolean }

/** Порядок попыток по выбранному режиму и возможностям браузера. */
export function pipelinePlan(mode: NoiseMode, capabilities: Capabilities): PipelineKind[] {
  if (mode === "off") return ["plain"];
  const worklet = capabilities.audioWorklet;
  if (mode === "strong" && worklet && capabilities.wasm) return ["rnnoise", "gate-worklet", "gate-main"];
  return worklet ? ["gate-worklet", "gate-main"] : ["gate-main"];
}

/** Ошибки доступа к устройству не лечатся запасным уровнем: пользователю нужно решение, а не молчаливая подмена. */
export function isDeviceError(error: unknown) {
  const name = (error as { name?: string } | null)?.name;
  return name === "NotAllowedError" || name === "NotFoundError" || name === "SecurityError" || name === "OverconstrainedError" || name === "NotReadableError";
}

/** Пробует уровни по очереди; возвращает первый, что запустился, и причину перехода с предыдущих. */
export async function runPlan(plan: readonly PipelineKind[], attempt: (kind: PipelineKind) => Promise<MicPipeline>): Promise<MicPipeline> {
  let reason: string | null = null;
  let last: unknown = null;
  for (const kind of plan) {
    try {
      const pipeline = await attempt(kind);
      return reason && !pipeline.fallback ? { ...pipeline, fallback: reason } : pipeline;
    } catch (error) {
      if (isDeviceError(error)) throw error;
      last = error;
      reason = error instanceof Error && error.message ? error.message : "режим недоступен в этом браузере";
    }
  }
  throw last ?? new Error("Микрофон недоступен");
}

export function browserCapabilities(): Capabilities {
  const secure = typeof window === "undefined" || window.isSecureContext !== false;
  return { audioWorklet: secure && typeof AudioContext !== "undefined" && typeof AudioWorkletNode !== "undefined", wasm: typeof WebAssembly === "object" };
}

const constraintsFor = (settings: AudioSettings, browserSuppression: boolean): MediaTrackConstraints => {
  const audio: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: browserSuppression, autoGainControl: false, channelCount: 1 };
  if (settings.deviceId) audio.deviceId = { exact: settings.deviceId };
  return audio;
};

/** Общая часть: калибровка и подписка на уровень поверх любого способа получить замеры. */
function withLevels(options: MicPipelineOptions) {
  let calibrating: number[] | null = null;
  return {
    emit(level: number, open: boolean) { calibrating?.push(levelToDb(level)); options.onLevel(level, open); },
    calibrate: (durationMs = 2500) => new Promise<number | null>((resolve) => {
      calibrating = [];
      setTimeout(() => { const levels = calibrating ?? []; calibrating = null; resolve(calibrationThreshold(levels)); }, durationMs);
    }),
  };
}

async function buildWorklet(kind: "rnnoise" | "gate-worklet", options: MicPipelineOptions): Promise<MicPipeline> {
  const { settings } = options;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: constraintsFor(settings, kind !== "rnnoise"), video: false });
  let context: AudioContext | null = null;
  const nodes: AudioNode[] = [];
  const stopAll = () => {
    for (const node of nodes) { try { node.disconnect(); } catch { /* уже отключён */ } }
    const destroyable = nodes.find((node) => typeof (node as { destroy?: () => void }).destroy === "function") as { destroy(): void } | undefined;
    try { destroyable?.destroy(); } catch { /* ресурсы освобождены */ }
    stream.getTracks().forEach((track) => track.stop());
    void context?.close().catch(() => {});
  };
  try {
    const AudioContextClass = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    // RNNoise рассчитан на 48 кГц; для порога частота не важна, но единая цепочка проще.
    context = new AudioContextClass({ sampleRate: 48_000, latencyHint: "interactive" });
    const ctx = context;
    await ctx.resume();
    const [{ default: gateUrl }] = await Promise.all([import("./noise-gate-worklet.ts?worker&url")]);
    await ctx.audioWorklet.addModule(gateUrl);
    const source = ctx.createMediaStreamSource(stream);
    const highpass = ctx.createBiquadFilter(); highpass.type = "highpass"; highpass.frequency.value = 100; highpass.Q.value = 0.707;
    nodes.push(source, highpass);
    source.connect(highpass);
    let tail: AudioNode = highpass;
    if (kind === "rnnoise") {
      // Библиотека и WASM грузятся только при включённом «сильном» режиме.
      const [lib, workletUrl, wasmUrl, simdUrl] = await Promise.all([
        import("@sapphi-red/web-noise-suppressor"),
        import("@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url").then((module) => module.default),
        import("@sapphi-red/web-noise-suppressor/rnnoise.wasm?url").then((module) => module.default),
        import("@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url").then((module) => module.default),
      ]);
      const wasmBinary = await lib.loadRnnoise({ url: wasmUrl, simdUrl });
      await ctx.audioWorklet.addModule(workletUrl);
      const rnnoise = new lib.RnnoiseWorkletNode(ctx, { maxChannels: 1, wasmBinary });
      nodes.push(rnnoise); tail.connect(rnnoise); tail = rnnoise;
    }
    const gate = new AudioWorkletNode(ctx, "adaptive-noise-gate", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], processorOptions: { manualOpenDb: settings.sensitivityDb } });
    nodes.push(gate); tail.connect(gate);
    const destination = ctx.createMediaStreamDestination();
    nodes.push(destination); gate.connect(destination);

    const levels = withLevels(options);
    let state: GateState | null = null;
    gate.port.onmessage = (event: MessageEvent<{ db: number; open: boolean; floorDb: number; openDb: number }>) => {
      const { db, open, floorDb, openDb } = event.data;
      state = { open, floorDb, openDb, closeDb: openDb - 6 };
      levels.emit(Math.pow(10, db / 20), open);
    };
    // Система может приостановить контекст (iOS: звонок, блокировка): пробуем вернуть, иначе сообщаем.
    ctx.onstatechange = () => {
      if (ctx.state === "suspended" || (ctx.state as string) === "interrupted") void ctx.resume().catch(() => options.onLost?.("Звук приостановлен системой"));
      else if (ctx.state === "closed") options.onLost?.("Звуковой контекст закрыт");
    };
    stream.getAudioTracks().forEach((track) => track.addEventListener("ended", () => options.onLost?.("Микрофон отключён")));
    return {
      stream: destination.stream, kind, fallback: null,
      stop() { gate.port.onmessage = null; ctx.onstatechange = null; stopAll(); },
      gateState: () => state,
      setSensitivity: (db) => gate.port.postMessage({ manualDb: db }),
      setMuted: (muted) => gate.port.postMessage({ muted }),
      calibrate: levels.calibrate,
    };
  } catch (error) {
    stopAll();
    throw error;
  }
}

async function buildMain(kind: "gate-main" | "plain", options: MicPipelineOptions): Promise<MicPipeline> {
  const { settings } = options;
  const gate = kind === "plain" ? null : createNoiseGate({ manualOpenDb: settings.sensitivityDb });
  const levels = withLevels(options);
  const meter = await startMicMeter((level, open) => levels.emit(level, open), { gate, deviceId: settings.deviceId });
  meter.stream.getAudioTracks().forEach((track) => track.addEventListener("ended", () => options.onLost?.("Микрофон отключён")));
  return {
    stream: meter.stream, kind, fallback: null,
    stop: () => meter.stop(),
    gateState: () => meter.gateState(),
    setSensitivity: (db) => gate?.setManual(db),
    setMuted: (muted) => meter.setMuted(muted),
    calibrate: levels.calibrate,
  };
}

/** Запускает микрофон по настройкам; при сбое переходит на более простой уровень и сообщает причину в `fallback`. */
export function startMicPipeline(options: MicPipelineOptions, capabilities: Capabilities = browserCapabilities()): Promise<MicPipeline> {
  const plan = pipelinePlan(options.settings.noiseMode, capabilities);
  return runPlan(plan, (kind) => kind === "rnnoise" || kind === "gate-worklet" ? buildWorklet(kind, options) : buildMain(kind, options));
}

export const PIPELINE_LABEL: Record<PipelineKind, string> = {
  rnnoise: "Сильное шумоподавление (RNNoise) и порог",
  "gate-worklet": "Порог по уровню (в аудиопотоке)",
  "gate-main": "Порог по уровню (упрощённый)",
  plain: "Только шумоподавление браузера",
};
