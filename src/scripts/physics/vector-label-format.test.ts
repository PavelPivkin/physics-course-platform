import assert from "node:assert/strict";
import test from "node:test";
import { vectorSymbolLatex, vectorValueLatex } from "./vector-label-format.ts";

test("оформляет силы и другие векторные величины через KaTeX", () => {
  assert.equal(vectorSymbolLatex("Fтяж"), "\\vec{F}_{\\mathrm{тяж}}");
  assert.equal(vectorSymbolLatex("Fₐ"), "\\vec{F}_{\\mathrm{A}}");
  assert.equal(vectorSymbolLatex("v"), "\\vec{v}");
  assert.equal(vectorSymbolLatex("ΣF"), "\\sum\\vec{F}");
  assert.match(vectorValueLatex("N", 12.5, "Н", "расч."), /\\vec\{N\}/);
});
