/**
 * AudioWorklet: адаптивный шумовой порог. Логика общая с запасным путём на основном потоке
 * (`noise-gate-core.ts`), здесь она работает на аудиопотоке без задержек и пропусков кадров.
 * Выход плавно гасится и открывается (`smoothGain`), поэтому щелчков нет. Модуль собирается Vite как отдельный файл.
 */
import { createNoiseGate, levelToDb, smoothGain, type GateOptions } from "./noise-gate-core.ts";

declare const currentTime: number;
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: unknown);
}
declare function registerProcessor(name: string, processor: new (options: { processorOptions?: GateOptions }) => AudioWorkletProcessor): void;

/** Сообщения от основного потока: `{ manualDb }` — ручной порог, `{ muted }` — принудительно закрыть, `{ reset }`. */
type Command = { manualDb?: number | null; muted?: boolean; reset?: boolean };
/** Раз в `REPORT_EVERY` блоков (128 кадров ≈ 2,7 мс при 48 кГц) уходит отчёт: уровень, состояние порога. */
const REPORT_EVERY = 8;

class AdaptiveNoiseGate extends AudioWorkletProcessor {
  private readonly gate;
  private gain = 0;
  private muted = false;
  private blocks = 0;

  constructor(options: { processorOptions?: GateOptions }) {
    super();
    this.gate = createNoiseGate(options.processorOptions ?? {});
    this.port.onmessage = (event: MessageEvent<Command>) => {
      const command = event.data;
      if (!command || typeof command !== "object") return;
      if ("manualDb" in command) this.gate.setManual(command.manualDb ?? null);
      if (typeof command.muted === "boolean") this.muted = command.muted;
      if (command.reset) this.gate.reset();
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    const input = inputs[0], output = outputs[0];
    if (!output?.length) return true;
    const frames = output[0].length;
    if (!input?.length) { for (const channel of output) channel.fill(0); return true; }
    let sum = 0;
    const lead = input[0];
    for (let index = 0; index < frames; index += 1) sum += lead[index] * lead[index];
    const db = levelToDb(Math.sqrt(sum / frames));
    const state = this.gate.update(db, currentTime * 1000);
    const target = state.open && !this.muted ? 1 : 0;
    this.gain = smoothGain(this.gain, target, (frames / sampleRate) * 1000);
    for (let channel = 0; channel < output.length; channel += 1) {
      const source = input[Math.min(channel, input.length - 1)], destination = output[channel];
      for (let index = 0; index < frames; index += 1) destination[index] = source[index] * this.gain;
    }
    this.blocks += 1;
    if (this.blocks % REPORT_EVERY === 0) this.port.postMessage({ db, open: state.open && !this.muted, floorDb: state.floorDb, openDb: state.openDb });
    return true;
  }
}

registerProcessor("adaptive-noise-gate", AdaptiveNoiseGate);
export {};
