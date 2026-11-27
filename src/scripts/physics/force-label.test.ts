import assert from "node:assert/strict";
import test from "node:test";
import { nextIndexedForceLabel } from "./force-label.ts";

test("последовательно нумерует нейтральные силы", () => {
  assert.equal(nextIndexedForceLabel([]), "F1");
  assert.equal(nextIndexedForceLabel(["F1", "F2", "Fтяж"]), "F3");
  assert.equal(nextIndexedForceLabel(["F₁", "F_{3}"]), "F4");
});
