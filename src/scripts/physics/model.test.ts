import assert from "node:assert/strict";
import test from "node:test";
import { AtomEntity, AxesEntity, BlockEntity, createPhysicsEntity, forceRoleForLabel, PhysicsScene, TextEntity, textBox, SurfaceEntity, type BoardObject } from "./model.ts";

test("определяет роль силы тяжести по подписи на границе ввода", () => {
  assert.equal(forceRoleForLabel("Fтяж"), "gravity");
  assert.equal(forceRoleForLabel("F"), "external");
});

function fixture(): BoardObject[] {
  return [
    { id: "frame", kind: "frame", color: "#639bf2", x: 100, y: 100, w: 400, h: 300 },
    { id: "body", kind: "block", color: "#639bf2", x: 80, y: 100, w: 80, h: 50, parentId: "frame" },
    { id: "force", kind: "vector", color: "#ff401c", x1: 80, y1: 100, x2: 80, y2: 160, parentId: "body" },
    { id: "spring", kind: "spring", color: "#ff401c", x1: 0, y1: 100, x2: 80, y2: 100, parentId: "frame", targetId: "body" },
  ];
}

test("перемещение фрейма переносит все дочерние объекты один раз", () => {
  const scene = new PhysicsScene(fixture());
  scene.translate(["frame"], 25, -10);

  assert.deepEqual({ x: scene.get("frame")?.x, y: scene.get("frame")?.y }, { x: 125, y: 90 });
  assert.deepEqual({ x: scene.get("body")?.x, y: scene.get("body")?.y }, { x: 105, y: 90 });
  assert.deepEqual({ x1: scene.get("force")?.x1, y1: scene.get("force")?.y1, x2: scene.get("force")?.x2, y2: scene.get("force")?.y2 }, { x1: 105, y1: 90, x2: 105, y2: 150 });
  assert.deepEqual({ x1: scene.get("spring")?.x1, y1: scene.get("spring")?.y1, x2: scene.get("spring")?.x2, y2: scene.get("spring")?.y2 }, { x1: 25, y1: 90, x2: 105, y2: 90 });
});

test("сдвиг шаблона двигает подписи колонки, а сдвиг фрейма — только его потомков", () => {
  const objects: BoardObject[] = [
    { id: "solution", kind: "solution-template", color: "#fff", x: 540, y: 340, w: 1080, h: 680 },
    { id: "frame", kind: "frame", color: "#fff", x: 790, y: 200, w: 400, h: 200, parentId: "solution" },
    { id: "in-frame", kind: "text", color: "#fff", x: 790, y: 200, text: "внутри", w: 80, h: 40, parentId: "frame" },
    { id: "in-column", kind: "formula", color: "#fff", x: 600, y: 450, text: "F=ma", parentId: "solution" },
    { id: "column-text", kind: "text", color: "#fff", x: 620, y: 480, text: "пояснение", w: 120, h: 40, parentId: "solution" },
  ];
  const scene = new PhysicsScene(objects);
  scene.translate(["frame"], 10, 0);
  assert.equal(scene.get("in-frame")?.x, 800);
  assert.equal(scene.get("in-column")?.x, 600);
  assert.equal(scene.get("column-text")?.x, 620);
  scene.translate(["solution"], 0, 15);
  assert.equal(scene.get("in-column")?.y, 465);
  assert.equal(scene.get("column-text")?.y, 495);
  assert.equal(scene.get("frame")?.y, 215);
  assert.equal(scene.get("in-frame")?.y, 215);
});

test("текст растягивается по ширине и высоте и держит левый верхний угол", () => {
  const text: BoardObject = { id: "label", kind: "text", color: "#fff", x: 100, y: 100, text: "подпись", w: 200, h: 80 };
  const before = textBox(text);
  const entity = new TextEntity(text);
  const handle = entity.resizeHandles().find((item) => item.handle === "resize-se");
  assert.ok(handle);
  assert.equal(entity.resizeHandles().length, 8);
  entity.resize({ point: { x: handle.point.x + 40, y: handle.point.y + 30 }, original: structuredClone(text), proportional: false, handle: "resize-se" });
  assert.equal(text.w, 240);
  assert.equal(text.h, 110);
  assert.equal(text.textFixedWidth, true);
  const after = textBox(text);
  assert.equal(after.left, before.left);
  assert.equal(after.top, before.top);
});

test("вертикальная ручка текста не фиксирует ширину переноса", () => {
  const text: BoardObject = { id: "label", kind: "text", color: "#fff", x: 100, y: 100, text: "подпись", w: 200, h: 80 };
  const entity = new TextEntity(text);
  const handle = entity.resizeHandles().find((item) => item.handle === "resize-s");
  assert.ok(handle);
  entity.resize({ point: { x: handle.point.x, y: handle.point.y + 20 }, original: structuredClone(text), proportional: false, handle: "resize-s" });
  assert.equal(text.h, 100);
  assert.equal(text.textFixedWidth, undefined);
});

test("TaskSolutionEntity наследует resize и переносит связанные элементы", () => {
  const objects: BoardObject[] = [
    { id: "solution", kind: "solution-template", color: "#fff", x: 500, y: 400, w: 1080, h: 680 },
    { id: "formula", kind: "formula", color: "#fff", x: 600, y: 450, text: "F=ma", parentId: "solution" },
  ];
  const scene = new PhysicsScene(objects);
  const entity = scene.entity(objects[0]);
  assert.equal(entity.capabilities.resizable, true);
  scene.translate(["solution"], 20, -10);
  assert.equal(objects[1].x, 620);
  assert.equal(objects[1].y, 440);
});

test("меняет цвет группы, сохраняя векторы и надписи белыми", () => {
  const scene = new PhysicsScene(fixture());

  scene.setColor(["body", "force", "spring"], "#ff401c");

  assert.equal(scene.get("body")?.color, "#ff401c");
  assert.equal(scene.get("spring")?.color, "#ff401c");
  assert.equal(scene.get("force")?.color, "#ffffff");
});

test("удаление тела удаляет приложенные силы и закреплённые пружины", () => {
  const scene = new PhysicsScene(fixture());
  scene.remove(new Set(["body"]));
  assert.deepEqual(scene.objects.map((object) => object.id), ["frame"]);
});

test("валидация удаляет силы без физического тела", () => {
  const objects = fixture().filter((object) => object.id !== "body");
  const scene = new PhysicsScene(objects);
  scene.validateForces();
  assert.equal(scene.get("force"), undefined);
});

test("перемещает поверхности, нити и схематические объекты", () => {
  const objects: BoardObject[] = [
    { id: "surface", kind: "surface", color: "#fff", x: 40, y: 50, w: 200 },
    { id: "rope", kind: "rope", color: "#fff", x1: 10, y1: 20, x2: 30, y2: 40 },
    { id: "atom", kind: "atom", color: "#fff", x: 70, y: 80 },
  ];
  const scene = new PhysicsScene(objects);

  scene.translate(["surface", "rope", "atom"], 15, -5);

  assert.deepEqual({ x: scene.get("surface")?.x, y: scene.get("surface")?.y }, { x: 55, y: 45 });
  assert.deepEqual({ x1: scene.get("rope")?.x1, y1: scene.get("rope")?.y1, x2: scene.get("rope")?.x2, y2: scene.get("rope")?.y2 }, { x1: 25, y1: 15, x2: 45, y2: 35 });
  assert.deepEqual({ x: scene.get("atom")?.x, y: scene.get("atom")?.y }, { x: 85, y: 75 });
});

test("учитывает масштаб схем и подпись тепловой ёмкости в границах", () => {
  const objects: BoardObject[] = [
    { id: "atom", kind: "atom", color: "#fff", x: 100, y: 100, scale: 2 },
    { id: "container", kind: "container", color: "#fff", x: 300, y: 200, w: 240, h: 120 },
  ];
  const scene = new PhysicsScene(objects);

  assert.deepEqual(scene.entity(objects[0]).bounds(), { left: -44, top: -44, right: 244, bottom: 308 });
  assert.deepEqual(scene.entity(objects[1]).bounds(), { left: 180, top: 140, right: 420, bottom: 302 });
});

test("фабрика создаёт специализированные сущности с capabilities", () => {
  const block = createPhysicsEntity({ id: "block", kind: "block", color: "#fff" });
  const surface = createPhysicsEntity({ id: "surface", kind: "surface", color: "#fff" });
  const atom = createPhysicsEntity({ id: "atom", kind: "atom", color: "#fff" });
  const axes = createPhysicsEntity({ id: "axes", kind: "axes", color: "#fff" });

  assert.ok(block instanceof BlockEntity);
  assert.ok(surface instanceof SurfaceEntity);
  assert.ok(atom instanceof AtomEntity);
  assert.ok(axes instanceof AxesEntity);
  assert.deepEqual(block.capabilities, { movable: true, resizable: true, rotatable: true, scalable: false });
  assert.equal(surface.capabilities.resizable, true);
  assert.equal(atom.capabilities.scalable, true);
  assert.equal(axes.capabilities.resizable, true);
});

test("сущность сама описывает и ограничивает поля inspector", () => {
  const surface: BoardObject = { id: "surface", kind: "surface", color: "#fff", friction: .2, staticFriction: .3 };
  const entity = createPhysicsEntity(surface);

  assert.deepEqual(entity.inspectorFields().map((item) => item.property), ["w", "friction", "staticFriction", "angle"]);
  assert.equal(entity.applyNumericProperty("friction", 9), true);
  assert.equal(surface.friction, 2);
  assert.equal(surface.staticFriction, 2);
  assert.equal(entity.applyNumericProperty("unknown", 1), false);
});

test("повёрнутый прямоугольный объект изменяет размер в локальных осях", () => {
  const block: BoardObject = { id: "block", kind: "block", color: "#fff", x: 0, y: 0, w: 100, h: 50, angle: 90 };
  const entity = createPhysicsEntity(block);

  entity.resize({ point: { x: -50, y: 100 }, original: structuredClone(block), proportional: false, handle: "resize-se" });

  assert.equal(block.w, 150);
  assert.equal(block.h, 75);
  assert.deepEqual({ x: block.x, y: block.y }, { x: -12.5, y: 25 });
});

test("изменяет прямоугольник за сторону относительно противоположного края", () => {
  const block: BoardObject = { id: "block", kind: "block", color: "#fff", x: 100, y: 100, w: 100, h: 60 };
  const entity = createPhysicsEntity(block);

  entity.resize({ point: { x: 180, y: 100 }, original: structuredClone(block), proportional: false, handle: "resize-e" });

  assert.deepEqual({ x: block.x, y: block.y, w: block.w, h: block.h }, { x: 115, y: 100, w: 130, h: 60 });
});

test("Shift сохраняет пропорции при изменении размера за угол", () => {
  const block: BoardObject = { id: "block", kind: "block", color: "#fff", x: 100, y: 100, w: 100, h: 50 };
  const entity = createPhysicsEntity(block);

  entity.resize({ point: { x: 200, y: 145 }, original: structuredClone(block), proportional: true, handle: "resize-se" });

  assert.equal(block.w, 150);
  assert.equal(block.h, 75);
  assert.deepEqual({ x: block.x, y: block.y }, { x: 125, y: 112.5 });
});

test("масштабируемая схема инкапсулирует пропорциональный resize", () => {
  const atom: BoardObject = { id: "atom", kind: "atom", color: "#fff", x: 10, y: 20, scale: 1 };
  const entity = createPhysicsEntity(atom);

  entity.resize({ point: { x: 10 + 72 * 2, y: 20 + 104 * 2 }, original: structuredClone(atom), proportional: false });

  assert.equal(atom.scale, 2);
  assert.deepEqual(entity.resizeHandle(), { x: 154, y: 228 });
});

test("перемещение тела переносит закреплённый конец нити", () => {
  const objects: BoardObject[] = [
    { id: "frame", kind: "frame", color: "#fff", x: 200, y: 200 },
    { id: "body", kind: "ball", color: "#fff", x: 100, y: 100, r: 20, parentId: "frame" },
    { id: "rope", kind: "rope", color: "#fff", x1: 100, y1: 100, x2: 200, y2: 100, sourceId: "body", parentId: "frame" },
  ];
  const scene = new PhysicsScene(objects);

  scene.translate(["body"], 20, 30);

  assert.deepEqual({ x1: scene.get("rope")?.x1, y1: scene.get("rope")?.y1, x2: scene.get("rope")?.x2, y2: scene.get("rope")?.y2 }, { x1: 120, y1: 130, x2: 200, y2: 100 });
});

test("удаление тела удаляет связанную с ним нить", () => {
  const objects: BoardObject[] = [
    { id: "frame", kind: "frame", color: "#fff", x: 200, y: 200 },
    { id: "body", kind: "ball", color: "#fff", x: 100, y: 100, r: 20, parentId: "frame" },
    { id: "rope", kind: "rope", color: "#fff", x1: 100, y1: 100, x2: 200, y2: 100, sourceId: "body", parentId: "frame" },
  ];
  const scene = new PhysicsScene(objects);

  scene.remove(new Set(["body"]));

  assert.equal(scene.get("rope"), undefined);
});

test("перемещение плоскости переносит сидящий брусок и его силу один раз", () => {
  const objects: BoardObject[] = [
    { id: "frame", kind: "frame", color: "#fff", x: 300, y: 200, w: 600, h: 400 },
    { id: "surface", kind: "surface", color: "#fff", x: 300, y: 250, w: 300, parentId: "frame" },
    { id: "body", kind: "block", color: "#fff", x: 300, y: 222, w: 80, h: 50, parentId: "frame" },
    { id: "force", kind: "vector", color: "#fff", x1: 300, y1: 222, x2: 300, y2: 280, parentId: "body" },
  ];
  const scene = new PhysicsScene(objects);

  scene.translate(["surface"], 40, -10);

  assert.equal(scene.get("body")?.parentId, "surface");
  assert.deepEqual({ x: scene.get("surface")?.x, y: scene.get("surface")?.y }, { x: 340, y: 240 });
  assert.deepEqual({ x: scene.get("body")?.x, y: scene.get("body")?.y }, { x: 340, y: 212 });
  assert.deepEqual({ x1: scene.get("force")?.x1, y1: scene.get("force")?.y1, x2: scene.get("force")?.x2, y2: scene.get("force")?.y2 }, { x1: 340, y1: 212, x2: 340, y2: 270 });

  scene.translate(["frame"], 15, 5);
  assert.deepEqual({ x: scene.get("surface")?.x, y: scene.get("surface")?.y }, { x: 355, y: 245 });
  assert.deepEqual({ x: scene.get("body")?.x, y: scene.get("body")?.y }, { x: 355, y: 217 });
  assert.deepEqual({ x1: scene.get("force")?.x1, y1: scene.get("force")?.y1, x2: scene.get("force")?.x2, y2: scene.get("force")?.y2 }, { x1: 355, y1: 217, x2: 355, y2: 275 });
});

test("плоскость не усыновляет тело, которое лишь попало в широкую зону прилипания", () => {
  const objects: BoardObject[] = [
    { id: "frame", kind: "frame", color: "#fff", x: 300, y: 200, w: 600, h: 400 },
    { id: "surface", kind: "surface", color: "#fff", x: 300, y: 250, w: 300, parentId: "frame" },
    { id: "body", kind: "block", color: "#fff", x: 300, y: 180, w: 80, h: 50, parentId: "frame" },
  ];
  const scene = new PhysicsScene(objects);

  scene.translate(["surface"], 10, 0);

  assert.equal(scene.get("body")?.parentId, "frame");
  assert.equal(scene.get("body")?.x, 300);
});

test("удаление плоскости удаляет сидящий брусок и закреплённую пружину", () => {
  const objects: BoardObject[] = [
    { id: "frame", kind: "frame", color: "#fff", x: 300, y: 200, w: 600, h: 400 },
    { id: "surface", kind: "surface", color: "#fff", x: 300, y: 250, w: 300, parentId: "frame" },
    { id: "body", kind: "block", color: "#fff", x: 300, y: 222, w: 80, h: 50, parentId: "surface" },
    { id: "spring", kind: "spring", color: "#fff", x1: 200, y1: 222, x2: 300, y2: 222, parentId: "frame", targetId: "body" },
  ];
  const scene = new PhysicsScene(objects);

  scene.remove(new Set(["surface"]));

  assert.deepEqual(scene.objects.map((object) => object.id), ["frame"]);
});

test("прилипание к плоскости делает её родителем, сход возвращает фрейм", () => {
  const objects: BoardObject[] = [
    { id: "frame", kind: "frame", color: "#fff", x: 300, y: 200, w: 600, h: 400 },
    { id: "surface", kind: "surface", color: "#fff", x: 300, y: 250, w: 300, parentId: "frame" },
    { id: "body", kind: "block", color: "#fff", x: 300, y: 200, w: 80, h: 50, parentId: "frame" },
  ];
  const scene = new PhysicsScene(objects);
  const attached = scene.attachBodyToSurface(objects[2], { x: 300, y: 200 });

  assert.equal(objects[2].parentId, "surface");
  assert.equal(attached.y, 222);

  const detached = scene.attachBodyToSurface(objects[2], { x: 300, y: 40 });
  assert.equal(objects[2].parentId, "frame");
  assert.deepEqual({ x: detached.x, y: detached.y, angle: detached.angle }, { x: 300, y: 40, angle: 0 });
});

test("удаление блока снимает с нити маршрут, но сохраняет её", () => {
  const objects: BoardObject[] = [
    { id: "frame", kind: "frame", color: "#fff", x: 200, y: 200 },
    { id: "pulley", kind: "pulley", color: "#fff", x: 200, y: 100, r: 40, parentId: "frame" },
    { id: "rope", kind: "rope", color: "#fff", x1: 100, y1: 200, x2: 300, y2: 200, pulleyId: "pulley", parentId: "frame" },
  ];
  const scene = new PhysicsScene(objects);

  scene.remove(new Set(["pulley"]));

  assert.equal(scene.get("pulley"), undefined);
  assert.equal(scene.get("rope")?.pulleyId, undefined);
});
