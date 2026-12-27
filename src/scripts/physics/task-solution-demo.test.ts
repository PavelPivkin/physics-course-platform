import assert from "node:assert/strict";
import test from "node:test";
import { createGuidedFrictionDemo, upgradeGuidedFrictionDemo } from "./task-solution-demo.ts";
import { normalizeTaskSolutionData, validateTaskSolution } from "./task-solution-model.ts";

test("демо-задача о трении содержит подсказки и проходит полную проверку", () => {
  let sequence = 0;
  const objects = createGuidedFrictionDemo(() => `demo-${++sequence}`);
  const template = objects.find((object) => object.kind === "solution-template");
  assert.ok(template);
  const data = normalizeTaskSolutionData(template.solution);
  assert.equal(data.mode, "guided");
  assert.equal(data.hints.length, 5);
  assert.equal(data.solutionSteps.length, 8);
  assert.equal(data.diagramHeight, 250);
  assert.equal(data.solutionSteps.some((step) => step.prompt.includes("самостоятельно")), false);
  assert.equal(data.solutionSteps[0]?.expectedBlockId, undefined);
  assert.equal(data.solutionSteps[1]?.expectedBlockId, "newton-vector");
  assert.ok(data.blocks.some((block) => block.id === "newton-vector" && block.content.includes("m\\vec a")));
  assert.equal(data.blocks.find((block) => block.id === "substitution")?.content.includes("0{,}4"), false);
  assert.equal(data.expected.answer.value, "0,4");
  assert.equal(validateTaskSolution(data).complete, false);
  const diagramFrame = objects.find((object) => object.kind === "frame" && object.parentId === template.id);
  assert.ok(diagramFrame);
  assert.ok(objects.some((object) => object.kind === "axes" && object.parentId === diagramFrame.id));
  assert.equal(objects.find((object) => object.kind === "spring" && object.parentId === diagramFrame.id)?.targetAnchor, "right");
  assert.equal(objects.find((object) => object.id === template.parentId)?.kind, "task-card");

  for (const row of data.givenRows) {
    const expected = data.expected.given.find((item) => item.symbol === row.symbol);
    if (!expected) continue;
    row.value = expected.value || "";
    row.unit = expected.unit || "";
    const si = data.siRows.find((item) => item.sourceId === row.id);
    if (si && expected.siValue !== undefined) {
      si.coefficient = String(expected.siValue).replace(".", ",");
      si.unit = expected.siUnit || "";
    }
  }
  data.assembledBlockIds = [...data.expected.solutionBlockIds];
  data.answer = { ...data.expected.answer };
  assert.equal(validateTaskSolution(data).complete, true);

  const withoutSi = normalizeTaskSolutionData(template.solution);
  for (const row of withoutSi.givenRows) {
    const expected = withoutSi.expected.given.find((item) => item.symbol === row.symbol);
    if (!expected) continue;
    row.value = expected.value || "";
    row.unit = expected.unit || "";
  }
  withoutSi.assembledBlockIds = [...withoutSi.expected.solutionBlockIds];
  withoutSi.answer = { ...withoutSi.expected.answer };
  assert.equal(validateTaskSolution(withoutSi).complete, true);
});

test("обновляет только прежнюю версию встроенной демо-задачи", () => {
  const legacy = createGuidedFrictionDemo(() => crypto.randomUUID());
  const template = legacy.find((object) => object.kind === "solution-template");
  assert.ok(template?.solution);
  template.solution.expected.solutionBlockIds = ["motion", "calculation"];
  template.solution.blocks.push({ id: "calculation", kind: "formula", content: "=0{,}4" });

  const upgraded = upgradeGuidedFrictionDemo(legacy, () => crypto.randomUUID());
  const upgradedTemplate = upgraded.find((object) => object.kind === "solution-template");
  const upgradedData = normalizeTaskSolutionData(upgradedTemplate?.solution);
  assert.equal(upgradedData.expected.solutionBlockIds.includes("calculation"), false);
  assert.equal(upgradedData.solutionSteps[1]?.expectedBlockId, "newton-vector");

  const custom = [{ ...template, id: "custom", label: "Моя задача" }];
  assert.equal(upgradeGuidedFrictionDemo(custom, () => crypto.randomUUID()), custom);
});

test("переносит старое текстовое условие демозадачи в прикреплённую карточку", () => {
  const legacy = createGuidedFrictionDemo(() => crypto.randomUUID());
  const template = legacy.find((object) => object.kind === "solution-template");
  assert.ok(template);
  legacy.push({ id: "legacy-text", kind: "text", color: "#fff", text: "Задача. Старое условие", x: 0, y: 0, parentId: template.id });

  const upgraded = upgradeGuidedFrictionDemo(legacy, () => crypto.randomUUID());
  assert.equal(upgraded.some((object) => object.id === "legacy-text"), false);
  const upgradedTemplate = upgraded.find((object) => object.id === template.id);
  const card = upgraded.find((object) => object.id === upgradedTemplate?.parentId);
  assert.equal(card?.kind, "task-card");
  assert.match(card?.text || "", /Коробку массой 10 кг/);
});
