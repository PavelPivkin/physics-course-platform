import assert from "node:assert/strict";
import test from "node:test";
import { PhysicsScene, createPhysicsEntity, InkGroupEntity, type BoardObject } from "../model.ts";
import { createInkGroup, findAttachTarget, inkGroupStrokesInWorld } from "./ink-group.ts";
import type { InkStroke } from "./ink-model.ts";

const strokes: InkStroke[] = [
  { id: "a", pts: [100, 200, .5, 140, 200, .5] },
  { id: "b", pts: [100, 240, .5, 140, 260, .7] },
];
const bounds = { left: 100, top: 200, right: 140, bottom: 260 };

test("слой хранит штрихи относительно центра и возвращает их в мировые координаты", () => {
  const group = createInkGroup(strokes, bounds, "g", "frame");
  assert.equal(group.kind, "ink-group");
  assert.equal(group.parentId, "frame");
  assert.deepEqual([group.x, group.y, group.w, group.h], [120, 230, 40, 60]);
  assert.deepEqual(group.strokes?.[0].pts, [-20, -30, .5, 20, -30, .5]);
  assert.deepEqual(inkGroupStrokesInWorld(group), strokes);
  // Давление сохраняется, масштаб применяется вокруг центра.
  assert.equal(group.strokes?.[1].pts[5], .7);
  assert.deepEqual(inkGroupStrokesInWorld({ ...group, scale: 2 })[0].pts, [80, 170, .5, 160, 170, .5]);
});

test("границы слоя зависят от масштаба", () => {
  const group = createInkGroup(strokes, bounds, "g");
  const entity = createPhysicsEntity({ ...group, scale: 2 });
  assert.ok(entity instanceof InkGroupEntity);
  assert.deepEqual(entity.bounds(), { left: 80, top: 170, right: 160, bottom: 290 });
});

const objects = (): BoardObject[] => [
  { id: "template", kind: "solution-template", color: "#fff", x: 500, y: 300, w: 1000, h: 600 },
  { id: "frame", kind: "frame", color: "#fff", x: 400, y: 300, w: 400, h: 300, parentId: "template" },
  { id: "block", kind: "block", color: "#fff", x: 400, y: 300, w: 100, h: 60, parentId: "frame" },
];

test("слой прикрепляется к самому маленькому объекту под центром", () => {
  const scene = new PhysicsScene(objects());
  assert.equal(findAttachTarget(scene, { x: 400, y: 300 })?.id, "block");
  assert.equal(findAttachTarget(scene, { x: 250, y: 300 })?.id, "frame");
  assert.equal(findAttachTarget(scene, { x: 900, y: 300 })?.id, "template");
  assert.equal(findAttachTarget(scene, { x: 5000, y: 5000 }), undefined);
  assert.equal(findAttachTarget(scene, { x: 400, y: 300 }, "block")?.id, "frame");
});

test("подписи и другие слои не становятся родителями", () => {
  const scene = new PhysicsScene([
    { id: "label", kind: "text", color: "#fff", x: 50, y: 50, text: "подпись" },
    createInkGroup(strokes, { left: 0, top: 0, right: 300, bottom: 300 }, "other"),
  ]);
  assert.equal(findAttachTarget(scene, { x: 50, y: 50 }), undefined);
});

test("прикреплённый слой двигается вместе с родителем: бруском, фреймом и шаблоном", () => {
  const list = objects();
  list.push(createInkGroup(strokes, bounds, "on-block", "block"), createInkGroup(strokes, bounds, "on-template", "template"));
  const scene = new PhysicsScene(list);
  const before = (id: string) => ({ x: scene.get(id)?.x, y: scene.get(id)?.y });
  const start = { block: before("on-block"), template: before("on-template") };
  scene.translate(["block"], 10, 5);
  assert.deepEqual(before("on-block"), { x: (start.block.x as number) + 10, y: (start.block.y as number) + 5 });
  assert.deepEqual(before("on-template"), start.template);
  scene.translate(["template"], 20, 0);
  assert.equal(scene.get("on-template")?.x, (start.template.x as number) + 20);
  // Слой, вложенный через брусок во фрейм, сдвигается один раз вместе с шаблоном.
  assert.equal(scene.get("on-block")?.x, (start.block.x as number) + 10 + 20);
});

test("удаление родителя удаляет прикреплённый слой", () => {
  const list = objects();
  list.push(createInkGroup(strokes, bounds, "layer", "block"));
  const scene = new PhysicsScene(list);
  assert.equal(scene.remove(new Set(["block"])).some((object) => object.id === "layer"), false);
});

test("цвет штрихов сохраняется при создании слоя и возврате в мир", () => {
  const colored: InkStroke[] = [{ id: "c", pts: [100, 200, .5, 140, 200, .5], color: "#ff401c" }];
  const layer = createInkGroup(colored, bounds, "layer-c");
  assert.equal(layer.strokes?.[0].color, "#ff401c");
  assert.equal(inkGroupStrokesInWorld(layer)[0].color, "#ff401c");
});
