import assert from "node:assert/strict";
import test from "node:test";

type Processor = { process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean; port: { onmessage: ((event: { data: unknown }) => void) | null; postMessage(message: unknown): void } };

/** Минимальная имитация глобальной области AudioWorklet: проверяем настоящий процессор, а не копию логики. */
async function load() {
  const posted: Array<Record<string, number | boolean>> = [];
  const globals = globalThis as Record<string, unknown>;
  const clock = { time: 0 };
  globals.currentTime = 0; globals.sampleRate = 48_000;
  Object.defineProperty(globals, "currentTime", { get: () => clock.time, configurable: true });
  globals.AudioWorkletProcessor = class { port = { onmessage: null as null | ((event: { data: unknown }) => void), postMessage: (message: unknown) => posted.push(message as Record<string, number | boolean>) }; };
  let Ctor: (new (options: unknown) => Processor) | null = null;
  globals.registerProcessor = (_name: string, processor: new (options: unknown) => Processor) => { Ctor = processor; };
  await import(`./noise-gate-worklet.ts?${Math.random()}`);
  return { make: (options: unknown = {}) => new Ctor!(options), posted, clock };
}

const block = (amplitude: number) => [new Float32Array(128).fill(amplitude)];
const run = (processor: Processor, clock: { time: number }, amplitude: number, blocks: number) => {
  let last = new Float32Array(128);
  for (let index = 0; index < blocks; index++) { clock.time += 128 / 48_000; const out = [new Float32Array(128)]; processor.process([block(amplitude)], [out[0] ? out : out]); last = out[0]; }
  return last;
};

test("gate worklet: loud speech passes smoothly, background is silenced, mute closes the channel, reports arrive", async () => {
  const { make, posted, clock } = await load();
  const processor = make({ processorOptions: {} });
  const quiet = run(processor, clock, 0.0005, 400);
  assert.equal(Math.max(...quiet.map(Math.abs)), 0, "тихий фон не проходит");
  const speech = run(processor, clock, 0.2, 40);
  assert.ok(Math.abs(speech[127]) > 0.15, "громкая речь открывает канал и проходит почти без ослабления");
  assert.ok(Math.abs(speech[0]) <= Math.abs(speech[127]) + 1e-6, "усиление нарастает плавно, без щелчка");
  assert.ok(posted.length > 0 && posted.at(-1)!.open === true, "основной поток получает отчёты об уровне");
  processor.port.onmessage?.({ data: { muted: true } });
  const muted = run(processor, clock, 0.2, 400);
  assert.ok(Math.max(...muted.map(Math.abs)) < 0.01, "режим «по кнопке»: канал закрыт даже при громкой речи");
  processor.port.onmessage?.({ data: { muted: false } });
  assert.ok(Math.abs(run(processor, clock, 0.2, 400)[127]) > 0.15, "после снятия режима речь снова проходит");
  processor.port.onmessage?.({ data: { manualDb: -10 } });
  const strict = run(processor, clock, 0.1, 400);
  assert.ok(Math.max(...strict.map(Math.abs)) < 0.01, "ручной порог выше уровня сигнала держит канал закрытым");
  assert.equal(processor.process([[]], [[new Float32Array(128)]]), true, "отсутствие входа не роняет процессор");
});
