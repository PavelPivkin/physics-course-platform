import assert from "node:assert/strict";
import test from "node:test";
import katex from "katex";
import { variant11Task21 } from "../../data/boardTasks.ts";
import { boardTaskToBankItem } from "../../lib/bank/convert.ts";
import { validateBankItemInput, validateBoardScene } from "../../lib/bank/validate.ts";
import { createTaskDocument } from "./task-scenes.ts";
import { readBoardPayload } from "./scene-storage.ts";
import { normalizeTaskSolutionData, validateTaskSolution } from "./task-solution-model.ts";

test("вариант 11 №21: исходные числа, полное, неполное и ошибочное решения", () => {
  const document = createTaskDocument(variant11Task21.id);
  validateBankItemInput(boardTaskToBankItem(variant11Task21));
  validateBoardScene(document);
  const template = document.objects.find((object) => object.kind === "solution-template")!;
  const data = normalizeTaskSolutionData(template.solution);
  assert.equal(validateTaskSolution(data).complete, false);
  assert.equal(data.expected.given.find((row) => row.symbol === "M")?.siValue, 60);
  assert.equal(data.expected.given.find((row) => row.symbol === "s")?.siValue, 1.6);
  assert.equal(60 / 3 * Math.sqrt(2 * .02 * 10 * 1.6), 16);
  assert.equal(data.hints.length, 5);
  assert.equal(data.solutionSteps.filter((step) => step.expectedBlockId).length, 8);
  assert.ok(!data.hints.some((hint) => hint.includes("16")));
  for (const block of data.blocks) {
    assert.ok(!block.content.includes("16"), "готовый ответ не раскрыт");
    if (block.kind === "formula") assert.doesNotThrow(() => katex.renderToString(block.content, { throwOnError: true }));
  }
  for (const row of data.givenRows) {
    const expected = data.expected.given.find((item) => item.symbol === row.symbol)!;
    if (!expected) continue;
    row.value = expected.value!;
    row.unit = expected.unit ?? "";
    const si = data.siRows.find((item) => item.sourceId === row.id)!;
    si.coefficient = String(expected.siValue).replace(".", ",");
    si.unit = expected.siUnit ?? "";
  }
  data.assembledBlockIds = [...data.expected.solutionBlockIds];
  data.answer = { value: "16", unit: "м/с" };
  assert.equal(validateTaskSolution(data).complete, true);
  const smallMass = data.givenRows.find((row) => row.symbol === "m")!;
  smallMass.value = "60";
  assert.equal(validateTaskSolution(data).given[smallMass.id], "incorrect");
  smallMass.value = "3";
  data.answer.value = "16,8"; // Ошибка: к массе конькобежца прибавили массу предмета.
  assert.equal(validateTaskSolution(data).answer, "incorrect");
  data.answer.value = "16";
  data.assembledBlockIds[4] = "energy-decoy";
  assert.equal(validateTaskSolution(data).solution, "incorrect");
  data.assembledBlockIds = data.expected.solutionBlockIds.slice(0, -1);
  assert.equal(validateTaskSolution(data).complete, false);
});

test("вариант 11 №21: сцепленная карточка, схема и режим без подсказок", () => {
  const document = createTaskDocument(variant11Task21.id);
  const restored = JSON.parse(JSON.stringify(document));
  assert.deepEqual(readBoardPayload(restored).map((object) => (object as { parentId?: string }).parentId), document.objects.map((object) => object.parentId));
  assert.deepEqual(normalizeTaskSolutionData(restored.objects.find((object: { kind: string }) => object.kind === "solution-template").solution), normalizeTaskSolutionData(document.objects.find((object) => object.kind === "solution-template")?.solution));
  const card = document.objects.find((object) => object.kind === "task-card")!;
  const template = document.objects.find((object) => object.kind === "solution-template")!;
  const frame = document.objects.find((object) => object.kind === "frame")!;
  assert.equal(card.text, variant11Task21.statement);
  assert.equal(template.parentId, card.id);
  assert.equal(frame.parentId, template.id);
  assert.equal(card.y! + card.h! / 2, template.y! - template.h! / 2);
  const skater = document.objects.find((object) => object.kind === "block" && object.mass === 60)!;
  const friction = document.objects.find((object) => object.label === "Fтр")!;
  const recoil = document.objects.find((object) => object.label === "откат")!;
  assert.equal(friction.parentId, skater.id);
  assert.ok(friction.x2! > friction.x1! && recoil.x2! < recoil.x1!);
  for (const vector of document.objects.filter((object) => object.kind === "vector")) {
    for (const x of [vector.x1!, vector.x2!]) assert.ok(Math.abs(x - frame.x!) <= frame.w! / 2);
    for (const y of [vector.y1!, vector.y2!]) assert.ok(Math.abs(y - frame.y!) <= frame.h! / 2);
  }
  const blank = createTaskDocument(variant11Task21.id, { mode: "template" });
  assert.ok(!blank.objects.some((object) => object.kind === "frame"));
  assert.equal(blank.objects.find((object) => object.kind === "solution-template")?.solution?.hints.length, 0);
  assert.equal(blank.objects.find((object) => object.kind === "task-card")?.text, card.text);
  const analog = createTaskDocument("momentum-skater-recoil");
  assert.equal(analog.objects.find((object) => object.kind === "solution-template")?.solution?.expected.given[0].siValue, 48);
});
