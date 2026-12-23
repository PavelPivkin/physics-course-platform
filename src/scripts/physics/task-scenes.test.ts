import assert from "node:assert/strict";
import test from "node:test";
import { mergeCatalogWithBank, type CatalogItem } from "../../data/itemCatalog.ts";
import { cloneTaskGroup, createTaskDocument, objectsForCatalogItem } from "./task-scenes.ts";
import { normalizeTaskSolutionData } from "./task-solution-model.ts";

test("cloneTaskGroup: новые id, сохранённые связи, карточка у заданной точки, исходник не меняется", () => {
  const original = createTaskDocument("friction-spring", (() => { let n = 0; return () => `old-${n++}`; })()).objects;
  const originalCard = original.find((object) => object.kind === "task-card");
  const originalX = originalCard?.x;
  const originalIds = original.map((object) => object.id);
  let n = 0;
  const cloned = cloneTaskGroup(original, { x: 100, y: 40 }, () => `new-${n++}`);
  assert.deepEqual(original.map((object) => object.id), originalIds);
  assert.equal(originalCard?.x, originalX);
  assert.equal(cloned.length, original.length);
  assert.ok(cloned.every((object) => object.id.startsWith("new-")));
  const card = cloned.find((object) => object.kind === "task-card");
  const template = cloned.find((object) => object.kind === "solution-template");
  assert.equal(card?.x, 100);
  assert.equal(card?.y, 40);
  assert.equal(template?.parentId, card?.id);
  const frame = cloned.find((object) => object.kind === "frame");
  assert.equal(frame?.parentId, template?.id);
});

test("mergeCatalogWithBank ставит новую задачу банка перед статическим каталогом", () => {
  const staticItems = [{ id: "old", title: "Старая", statement: "", sectionId: "mechanics", topicIds: [], topicTitles: [], formatId: "written", solveKind: "board" }] as CatalogItem[];
  const merged = mergeCatalogWithBank(staticItems, [{
    id: "board-mxrcqc6b", kind: "board", revision: 1, status: "published", title: "Нагрев льда", statement: "Нагреть лёд",
    sectionId: "thermal", topicIds: [], skillIds: [], tags: [], sourceTitle: "", sceneKind: "statement", hasScene: false, node: "",
  }]);
  assert.equal(merged[0]?.id, "board-mxrcqc6b");
  assert.equal(merged[1]?.id, "old");
  const duplicate = mergeCatalogWithBank(staticItems, [{
    id: "old", kind: "board", revision: 1, status: "published", title: "Старая", statement: "",
    sectionId: "mechanics", topicIds: [], skillIds: [], tags: [], sourceTitle: "", sceneKind: "statement", hasScene: false, node: "",
  }]);
  assert.equal(duplicate.length, 1);
});

test("objectsForCatalogItem: задача только из банка кладётся по условию", () => {
  const objects = objectsForCatalogItem("board-mxrcqc6b", {
    mode: "guided",
    idFactory: () => "new-card",
    statement: "Нагреть лёд",
    title: "Нагрев льда",
    sceneKind: "statement",
  });
  assert.equal(objects[0]?.kind, "task-card");
  assert.equal(objects[0]?.label, "Нагрев льда");
  assert.match(objects[0]?.text ?? "", /Нагреть лёд/);
});

test("objectsForCatalogItem: вопрос без сцены даёт карточку условия", () => {
  const objects = objectsForCatalogItem("v2-03", () => "card");
  assert.equal(objects.length, 1);
  assert.equal(objects[0]?.kind, "task-card");
  assert.match(objects[0]?.text ?? "", /ртути/);
});

test("objectsForCatalogItem: seminar кладёт карточку и схему без шаблона", () => {
  let n = 0;
  const seminar = objectsForCatalogItem("friction-spring", { mode: "seminar", idFactory: () => `s${n++}` });
  assert.ok(seminar.some((object) => object.kind === "task-card"));
  assert.ok(seminar.some((object) => object.kind === "frame"));
  assert.ok(!seminar.some((object) => object.kind === "solution-template"));
  n = 0;
  const guided = objectsForCatalogItem("friction-spring", { mode: "guided", idFactory: () => `g${n++}` });
  assert.ok(guided.some((object) => object.kind === "solution-template"));
});

test("objectsForCatalogItem: template сцепляет карточку с шаблоном и убирает схему", () => {
  let n = 0;
  const objects = objectsForCatalogItem("friction-spring", { mode: "template", idFactory: () => `t${n++}` });
  const card = objects.find((object) => object.kind === "task-card");
  const template = objects.find((object) => object.kind === "solution-template");
  assert.ok(card);
  assert.ok(template);
  assert.equal(template?.parentId, card?.id);
  assert.equal(template?.solution?.mode, "sandbox");
  assert.deepEqual(template?.solution?.hints, []);
  assert.ok(!objects.some((object) => object.kind === "frame"));
  assert.ok(template?.solution?.givenRows.some((row) => row.symbol === "m"));
});

test("objectsForCatalogItem: template для вопроса без сцены добавляет пустой шаблон", () => {
  let n = 0;
  const objects = objectsForCatalogItem("v2-03", { mode: "template", idFactory: () => `q${n++}` });
  const card = objects.find((object) => object.kind === "task-card");
  const template = objects.find((object) => object.kind === "solution-template");
  assert.equal(objects.length, 2);
  assert.equal(template?.parentId, card?.id);
  assert.equal(template?.solution?.mode, "sandbox");
});

test("createTaskDocument: guided содержит шаблон, seminar — карточку и схему без него", () => {
  const guided = createTaskDocument("friction-spring");
  assert.ok(guided.objects.some((object) => object.kind === "solution-template"));
  assert.ok(guided.objects.some((object) => object.kind === "task-card"));
  assert.ok(guided.objects.some((object) => object.kind === "frame"));

  let n = 0;
  const seminar = createTaskDocument("friction-spring", { mode: "seminar", idFactory: () => `s${n++}` });
  assert.ok(seminar.objects.some((object) => object.kind === "task-card"));
  assert.ok(seminar.objects.some((object) => object.kind === "frame"));
  assert.ok(!seminar.objects.some((object) => object.kind === "solution-template"));
  const frame = seminar.objects.find((object) => object.kind === "frame");
  assert.equal(frame?.parentId, undefined);
});

test("режимы сцены считаются из одного сохранённого документа", () => {
  let n = 0;
  const saved = createTaskDocument("friction-spring", { preserveIds: true, idFactory: () => `keep-${n++}` });
  n = 0;
  const guided = createTaskDocument("friction-spring", { mode: "guided", scene: saved, idFactory: () => `g${n++}` });
  n = 0;
  const template = createTaskDocument("friction-spring", { mode: "template", scene: saved, idFactory: () => `t${n++}` });
  n = 0;
  const seminar = createTaskDocument("friction-spring", { mode: "seminar", scene: saved, idFactory: () => `s${n++}` });
  assert.ok(guided.objects.some((object) => object.kind === "solution-template"));
  assert.ok(guided.objects.some((object) => object.kind === "frame"));
  assert.ok(template.objects.some((object) => object.kind === "solution-template"));
  assert.ok(!template.objects.some((object) => object.kind === "frame"));
  assert.ok(seminar.objects.some((object) => object.kind === "task-card"));
  assert.ok(seminar.objects.some((object) => object.kind === "frame"));
  assert.ok(!seminar.objects.some((object) => object.kind === "solution-template"));
});

test("задача на импульс содержит подсказки и полную цепочку решения", () => {
  let n = 0;
  const document = createTaskDocument("momentum-skater-recoil", { mode: "guided", idFactory: () => `m${n++}` });
  const template = document.objects.find((object) => object.kind === "solution-template");
  assert.ok(template?.solution);
  assert.equal(template.solution.hints.length, 5);
  assert.deepEqual(template.solution.expected.answer, { value: "16", unit: "м/с" });
  assert.ok(template.solution.expected.solutionBlockIds.includes("momentum-projection"));
  assert.ok(document.objects.some((object) => object.kind === "frame"));
});

test("задача из опубликованного банка открывается, даже если её нет в TS-реестре", async () => {
  const { hydratePublishedBank } = await import("../../lib/bank/published.ts");
  const { legacyBankItems } = await import("../../lib/bank/fromLegacy.ts");
  hydratePublishedBank([
    ...legacyBankItems(),
    {
      id: "hw-live-plate-warming",
      kind: "board",
      revision: 1,
      status: "published",
      title: "Нагрев пластины при ударе",
      statement: "На сколько нагреется пластина?",
      explanation: "Тепловой баланс.",
      node: "",
      sectionId: "thermal",
      topicIds: ["mechanical-energy"],
      skillIds: ["thermal.from-impact"],
      tags: [],
      source: { type: "analog", title: "Авторский аналог" },
      typicalErrors: [],
      inVariablePools: true,
      payload: { answer: "5 °C", solution: ["Найти энергию."] },
      sceneKind: "statement",
    },
  ]);
  try {
    const document = createTaskDocument("hw-live-plate-warming");
    assert.equal(document.objects.find((object) => object.kind === "task-card")?.label, "Нагрев пластины при ударе");
    assert.equal(document.objects.find((object) => object.kind === "task-card")?.text, "На сколько нагреется пластина?");
  } finally {
    hydratePublishedBank(legacyBankItems());
  }
});

test("сохранённая сцена statement-задачи открывается с guided-шаблоном, без сцены — только карточка", async () => {
  const { isPristineTaskDocument, shouldRefreshTaskDocument } = await import("./task-scenes.ts");
  const statementOnly = createTaskDocument("v2-21", { mode: "guided", sceneKind: "statement" });
  assert.deepEqual(statementOnly.objects.map((object) => object.kind), ["task-card"]);
  assert.equal(isPristineTaskDocument(statementOnly), true);
  const scene = {
    objects: [
      { id: "card", kind: "task-card" as const, color: "#ffffff", label: "Спутники", text: "Ио и Ганимед", x: 760, y: 140, w: 1080, h: 200 },
      {
        id: "solution", kind: "solution-template" as const, color: "#ffffff", label: "Решение", parentId: "card",
        x: 760, y: 640, w: 1080, h: 760,
        solution: normalizeTaskSolutionData({ mode: "guided", hints: ["Сила тяготения создаёт центростремительное ускорение."], solutionSteps: [{ id: "law", prompt: "Закон" }] }),
      },
    ],
  };
  const guided = createTaskDocument("v2-21", { mode: "guided", scene, statement: "Ио и Ганимед", title: "Спутники", sceneKind: "statement" });
  const template = guided.objects.find((object) => object.kind === "solution-template");
  assert.equal(template?.solution?.mode, "guided");
  assert.equal(template?.solution?.hints.length, 1);
  assert.equal(shouldRefreshTaskDocument(statementOnly, guided), true);
  assert.equal(shouldRefreshTaskDocument(guided, guided), false);
});

test("правка эталона: шаблон решения собирается из готового решения задачи банка", async () => {
  const { withItemSolutionTemplate, splitAnswer } = await import("./task-scenes.ts");
  assert.deepEqual(splitAnswer("0,25 кг"), { value: "0,25", unit: "кг" });
  assert.deepEqual(splitAnswer("Увеличится"), { value: "Увеличится", unit: "" });
  const item = { kind: "board" as const, explanation: "", payload: { answer: "3 м/с", solution: ["Запишем закон сохранения импульса.", "Выразим скорость."] } };
  const card = { id: "card", kind: "task-card" as const, color: "#ffffff", x: 600, y: 220, w: 900, h: 240 };
  const objects = withItemSolutionTemplate([card], item, () => "tpl");
  const template = objects.find((object) => object.kind === "solution-template");
  assert.ok(template, "шаблон добавлен");
  assert.equal(template?.parentId, "card");
  const solution = template?.solution as { solutionSteps: Array<{ prompt: string }>; expected: { answer: { value: string; unit: string } } };
  assert.equal(solution.solutionSteps.length, 2);
  assert.equal(solution.expected.answer.value, "3");
  assert.equal(solution.expected.answer.unit, "м/с");
  // Уже настроенный шаблон не трогаем.
  const again = withItemSolutionTemplate(objects.map((object) => (object.kind === "solution-template" ? { ...object } : object)), { ...item, payload: { answer: "9", solution: ["другое"] } });
  const kept = again.find((object) => object.kind === "solution-template")?.solution as { solutionSteps: Array<{ prompt: string }> };
  assert.equal(kept.solutionSteps[0]?.prompt, "Запишем закон сохранения импульса.");
  // Не board — сцена без изменений.
  const plain = [card];
  assert.equal(withItemSolutionTemplate(plain, { kind: "single", explanation: "", payload: { options: [], answer: 0 } }), plain);
});
