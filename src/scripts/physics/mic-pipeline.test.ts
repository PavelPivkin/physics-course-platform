import assert from "node:assert/strict";
import test from "node:test";
import { isDeviceError, pipelinePlan, runPlan, type MicPipeline, type PipelineKind } from "./mic-pipeline.ts";

const fake = (kind: PipelineKind): MicPipeline => ({ stream: {} as MediaStream, kind, fallback: null, stop() {}, gateState: () => null, setSensitivity() {}, setMuted() {}, calibrate: async () => null });
const caps = { audioWorklet: true, wasm: true };

test("plan: each mode degrades to the next simpler level, and the browser limits are respected", () => {
  assert.deepEqual(pipelinePlan("off", caps), ["plain"]);
  assert.deepEqual(pipelinePlan("standard", caps), ["gate-worklet", "gate-main"]);
  assert.deepEqual(pipelinePlan("strong", caps), ["rnnoise", "gate-worklet", "gate-main"]);
  assert.deepEqual(pipelinePlan("strong", { audioWorklet: true, wasm: false }), ["gate-worklet", "gate-main"]);
  assert.deepEqual(pipelinePlan("strong", { audioWorklet: false, wasm: true }), ["gate-main"]);
  assert.deepEqual(pipelinePlan("standard", { audioWorklet: false, wasm: false }), ["gate-main"]);
});

test("runPlan: first working level wins; failure of RNNoise falls back and says why", async () => {
  const tried: PipelineKind[] = [];
  const result = await runPlan(["rnnoise", "gate-worklet", "gate-main"], async (kind) => {
    tried.push(kind);
    if (kind === "rnnoise") throw new Error("WASM не загрузился");
    return fake(kind);
  });
  assert.deepEqual(tried, ["rnnoise", "gate-worklet"]);
  assert.equal(result.kind, "gate-worklet"); assert.equal(result.fallback, "WASM не загрузился");
  const direct = await runPlan(["gate-main"], async (kind) => fake(kind));
  assert.equal(direct.fallback, null);
});

test("runPlan: device and permission errors are not hidden by a fallback; exhausted plan rethrows the last error", async () => {
  let attempts = 0;
  const denied = Object.assign(new Error("denied"), { name: "NotAllowedError" });
  await assert.rejects(runPlan(["rnnoise", "gate-main"], async () => { attempts++; throw denied; }), /denied/);
  assert.equal(attempts, 1, "отказ в доступе не пробуем «обойти» другим режимом");
  assert.equal(isDeviceError(denied), true); assert.equal(isDeviceError(new Error("x")), false); assert.equal(isDeviceError(null), false);
  await assert.rejects(runPlan(["gate-worklet", "gate-main"], async (kind) => { throw new Error(`fail ${kind}`); }), /fail gate-main/);
});
