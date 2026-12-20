import assert from "node:assert/strict";
import test from "node:test";
import { calibrationThreshold, createNoiseGate, levelToDb, smoothGain } from "./noise-gate-core.ts";
import { defaultNoiseMode, normalizeAudioSettings, defaultAudioSettings } from "./audio-settings.ts";

/** Прогоняет ряд уровней (дБ) с шагом 20 мс, возвращает последовательность состояний канала. */
function run(gate: ReturnType<typeof createNoiseGate>, levels: number[], start = 0) {
  return levels.map((level, index) => gate.update(level, start + index * 20).open);
}

test("gate: near-field voice opens the channel, far voice and room noise do not", () => {
  const gate = createNoiseGate();
  assert.ok(run(gate, Array(50).fill(-65)).every((open) => !open));
  // Соседняя комната: речь около -52 дБ при шумовом поле -65 дБ — ниже абсолютного минимума порога.
  assert.ok(run(gate, Array(50).fill(-52), 1000).every((open) => !open));
  // Голос у микрофона около -25 дБ.
  assert.equal(run(gate, [-25], 2000)[0], true);
});

test("gate: hysteresis and hold keep words intact, then the channel closes", () => {
  const gate = createNoiseGate({ holdMs: 200 });
  gate.update(-25, 0);
  // Короткий провал между словами (ниже порога закрытия) не закрывает канал в пределах удержания.
  assert.equal(gate.update(-70, 100).open, true);
  assert.equal(gate.update(-70, 190).open, true);
  assert.equal(gate.update(-70, 400).open, false);
  // Уровень между порогами закрытия и открытия не закрывает открытый канал и не открывает закрытый.
  const closed = createNoiseGate({ manualOpenDb: -40 });
  assert.equal(closed.update(-43, 0).open, false);
  closed.update(-30, 20);
  assert.equal(closed.update(-43, 40).open, true);
});

test("gate: noise floor follows constant background but ignores own speech", () => {
  const gate = createNoiseGate({ minOpenDb: -80 });
  run(gate, Array(1500).fill(-45));
  assert.ok(Math.abs(gate.state().floorDb - -45) < 3, "постоянный гул становится фоном, канал не залипает");
  // Порог выше фона на запас, поэтому фон остаётся закрытым, а речь на 20 дБ громче — открывается.
  assert.equal(gate.update(-45, 40_000).open, false);
  assert.equal(gate.update(-20, 40_020).open, true);
  const floor = gate.state().floorDb;
  run(gate, Array(100).fill(-20), 40_040);
  assert.ok(gate.state().floorDb - floor <= 2.1, "две секунды собственной речи поднимают пол не более чем на 2 дБ");
});

test("gate: manual threshold overrides adaptive one and is clamped", () => {
  const gate = createNoiseGate();
  gate.setManual(-35);
  assert.equal(gate.state().openDb, -35);
  gate.setManual(5);
  assert.equal(gate.state().openDb, -10);
  gate.setManual(null);
  assert.ok(gate.state().openDb <= -33);
});

test("gate: calibration threshold uses the top percentile of silence plus margin", () => {
  assert.equal(calibrationThreshold([-60, -60]), null);
  const quiet = Array.from({ length: 100 }, (_, index) => -60 + (index % 10));
  const threshold = calibrationThreshold(quiet)!;
  assert.ok(threshold >= -51 && threshold <= -40);
  assert.equal(calibrationThreshold(Array(40).fill(0)), -10);
});

test("gate: level conversion and gain smoothing", () => {
  assert.equal(levelToDb(1), 0);
  assert.equal(levelToDb(0), -100);
  assert.ok(Math.abs(levelToDb(0.1) + 20) < 1e-9);
  let gain = 0;
  for (let i = 0; i < 10; i += 1) gain = smoothGain(gain, 1, 10);
  assert.ok(gain > 0.95);
  const release = smoothGain(1, 0, 10);
  assert.ok(release > 0.9, "закрытие медленнее открытия, нет щелчков");
});

test("audio settings: untrusted values are normalized, weak devices get the light mode", () => {
  assert.equal(defaultNoiseMode(2, undefined), "standard");
  assert.equal(defaultNoiseMode(8, 8), "strong");
  const base = defaultAudioSettings();
  assert.deepEqual(normalizeAudioSettings(null, base), base);
  const clean = normalizeAudioSettings({ noiseMode: "bad", sensitivityDb: 999, pushToTalk: "yes", deviceId: "a b/<" }, base);
  assert.equal(clean.noiseMode, base.noiseMode);
  assert.equal(clean.sensitivityDb, -10);
  assert.equal(clean.pushToTalk, false);
  assert.equal(clean.deviceId, "");
});
