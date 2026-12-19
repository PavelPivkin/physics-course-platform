import assert from "node:assert/strict";
import test from "node:test";
import { annotationHostAt, ensureTextSize, formulaAnchor, pastedFormulas, selectedAnnotationHost } from "./annotation-placement.ts";
import { textBox, type BoardObject } from "./model.ts";
import { createTaskSolutionData } from "./task-solution-model.ts";

function frame(id: string, x: number, parentId?: string): BoardObject {
  return { id, kind: "frame", color: "#fff", x, y: 200, w: 300, h: 220, parentId };
}

function sandboxTemplate(): BoardObject {
  return {
    id: "solution",
    kind: "solution-template",
    color: "#fff",
    x: 540,
    y: 340,
    w: 1080,
    h: 680,
    solution: createTaskSolutionData(),
  };
}

test("выделенный второй фрейм важнее первого, пустое выделение никого не выбирает", () => {
  const objects = [
    frame("first", 200),
    frame("second", 900),
    { id: "body", kind: "block", color: "#fff", x: 900, y: 200, w: 80, h: 40, parentId: "second" },
  ] satisfies BoardObject[];
  assert.equal(selectedAnnotationHost(objects, "second")?.id, "second");
  assert.equal(selectedAnnotationHost(objects, "body")?.id, "second");
  assert.equal(selectedAnnotationHost(objects, null), undefined);
  assert.equal(selectedAnnotationHost(objects, undefined), undefined);
});

test("клик в колонке «Решение» крепит к шаблону, клик во фрейме — к фрейму", () => {
  const template = sandboxTemplate();
  const scheme = frame("scheme", 790, template.id);
  const objects = [template, scheme];
  assert.equal(annotationHostAt(objects, { x: 790, y: 200 })?.id, "scheme");
  assert.equal(annotationHostAt(objects, { x: 520, y: 500 })?.id, "solution");
  assert.equal(annotationHostAt(objects, { x: 100, y: 100 }), undefined);
  const anchor = formulaAnchor(objects, template);
  assert.equal(annotationHostAt(objects, anchor)?.id, "solution");
  assert.ok(anchor.y > 200 + 110);
});

test("среди наложившихся фреймов берётся верхний, а не первый добавленный", () => {
  const objects = [frame("first", 400), frame("second", 400)];
  assert.equal(annotationHostAt(objects, { x: 400, y: 200 })?.id, "second");
});

test("guided-шаблон не принимает формулы и текст ни в колонку, ни во фрейм", () => {
  const template = sandboxTemplate();
  template.solution = createTaskSolutionData();
  if (template.solution) template.solution.mode = "guided";
  const scheme = frame("scheme", 790, template.id);
  const objects = [template, scheme];
  assert.equal(annotationHostAt(objects, { x: 790, y: 200 }), undefined);
  assert.equal(annotationHostAt(objects, { x: 520, y: 500 }), undefined);
  assert.equal(selectedAnnotationHost(objects, "scheme"), undefined);
  assert.equal(selectedAnnotationHost(objects, "solution"), undefined);
});

test("вставка формулы сохраняет LaTeX и родителя и получает новый id", () => {
  const [copy] = pastedFormulas(
    [{ text: "F=ma", color: "#fff", parentId: "second", x: 10, y: 20, w: 40, h: 18 }],
    () => "new-formula",
    24,
  );
  assert.ok(copy);
  assert.equal(copy.id, "new-formula");
  assert.equal(copy.kind, "formula");
  assert.equal(copy.text, "F=ma");
  assert.equal(copy.parentId, "second");
  assert.equal(copy.x, 34);
  assert.equal(copy.y, 44);
  assert.equal(copy.w, 40);
  assert.equal(copy.h, 18);
});

test("старый текст без размера получает рамку прежней оценки", () => {
  const text: BoardObject = { id: "label", kind: "text", color: "#fff", x: 100, y: 100, text: "аб" };
  const before = textBox(text);
  ensureTextSize(text);
  assert.deepEqual(textBox(text), before);
  assert.equal(text.w, before.right - before.left);
  assert.equal(text.h, before.bottom - before.top);
});
