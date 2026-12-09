import assert from "node:assert/strict";
import test from "node:test";
import {
  KOD_CODES_WITH_FORMULAS,
  boardFormulaById,
  boardFormulas,
  formulaPaletteFilterSections,
  formulaPaletteSections,
  formulasMatchingTopics,
  parseFormulaPaletteSection,
} from "../../data/boardFormulas.ts";

test("у каждой формульной строки кодификатора есть запись", () => {
  const codes = new Set(boardFormulas.map((formula) => formula.kod));
  for (const kod of KOD_CODES_WITH_FORMULAS) {
    assert.ok(codes.has(kod), `нет формулы для ${kod}`);
  }
});

test("Ньютон и импульс есть в векторной и скалярной форме", () => {
  const newton = boardFormulaById.get("newton-vector");
  const newtonProj = boardFormulaById.get("newton-projection");
  assert.equal(newton?.form, "vector");
  assert.equal(newtonProj?.form, "projection");
  assert.equal(newtonProj?.variantOf, "newton-vector");
  assert.equal(newton?.variantOf, "newton-projection");
  assert.match(newton?.latex ?? "", /\\vec\{F\}/);

  const momentum = boardFormulaById.get("momentum-vector");
  const momentumMod = boardFormulaById.get("momentum-scalar");
  assert.equal(momentum?.form, "vector");
  assert.equal(momentumMod?.form, "scalar");
  assert.equal(momentumMod?.variantOf, "momentum-vector");
});

test("фильтр по теме задачи ставит шпаргалку первой, остальное по разделам", () => {
  const matching = formulasMatchingTopics(["friction"]);
  assert.ok(matching.some((formula) => formula.id === "friction"));
  assert.ok(matching.some((formula) => formula.id === "hooke"));

  const sections = formulaPaletteSections(["friction"]);
  assert.equal(sections[0]?.id, "topic");
  assert.equal(sections[0]?.title, "По теме");
  assert.deepEqual(sections[0]?.formulas.map((formula) => formula.id), matching.map((formula) => formula.id));
  assert.ok(sections.some((section) => section.id === "mechanics"));
  assert.ok(sections.some((section) => section.id === "electro"));
  assert.ok(!sections.slice(1).some((section) => section.formulas.some((formula) => formula.id === "friction")));
});

test("без задачи палитра группируется по разделам кодификатора", () => {
  const sections = formulaPaletteSections();
  assert.ok(!sections.some((section) => section.id === "topic"));
  assert.deepEqual(sections.map((section) => section.id), ["mechanics", "thermal", "electro", "quantum"]);
  assert.equal(sections.reduce((sum, section) => sum + section.formulas.length, 0), boardFormulas.length);
});

test("фильтр по разделу оставляет только его формулы и прячет шпаргалку", () => {
  assert.deepEqual(formulaPaletteFilterSections.map((section) => section.id), ["mechanics", "thermal", "electro", "quantum"]);
  assert.equal(parseFormulaPaletteSection("thermal"), "thermal");
  assert.equal(parseFormulaPaletteSection("topic"), "");
  const thermal = formulaPaletteSections(["friction"], boardFormulas, "thermal");
  assert.deepEqual(thermal.map((section) => section.id), ["thermal"]);
  assert.ok(thermal[0]?.formulas.every((formula) => formula.kod.startsWith("2.")));
  assert.ok(!thermal.some((section) => section.id === "topic"));
});
