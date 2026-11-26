import assert from "node:assert/strict";
import test from "node:test";
import type { BoardObject } from "./model.ts";
import { coupleEmbeddedFrameResize, coupleSolutionTemplateResize, syncSolutionFrameLayout } from "./task-solution-frame-layout.ts";

const fixture = (): BoardObject[] => [
  { id: "solution", kind: "solution-template", color: "#fff", x: 760, y: 450, w: 1080, h: 680, solutionLayout: { givenWidth: 270, siWidth: 230, siCollapsed: false, givenHeight: 310, answerHeight: 160 } },
  { id: "frame", kind: "frame", color: "#fff", x: 500, y: 100, w: 720, h: 280, parentId: "solution" },
  { id: "body", kind: "block", color: "#fff", x: 500, y: 120, w: 80, h: 50, parentId: "frame" },
];

test("вкладывает физический фрейм в границы колонки Решение", () => {
  const objects = fixture();
  syncSolutionFrameLayout(objects, "solution");
  const template = objects[0], frame = objects[1], body = objects[2];
  const solutionLeft = (template.x || 0) - (template.w || 0) / 2 + 270 + 230;
  assert.equal(frame.w, 548);
  assert.equal(frame.x, solutionLeft + 290);
  assert.ok((frame.y || 0) - (frame.h || 0) / 2 >= (template.y || 0) - (template.h || 0) / 2 + 58);
  assert.equal((body.x || 0) - (frame.x || 0), 0);
  assert.equal((body.y || 0) - (frame.y || 0), 20);
});

test("изменение высоты вложенного фрейма меняет высоту родительского шаблона", () => {
  const objects = fixture();
  syncSolutionFrameLayout(objects, "solution");
  objects[1].h = 380;
  assert.equal(coupleEmbeddedFrameResize(objects, "frame", 280), true);
  assert.equal(objects[0].h, 780);
  assert.equal(objects[1].h, 380);
  assert.ok((objects[1].y || 0) + (objects[1].h || 0) / 2 <= (objects[0].y || 0) + (objects[0].h || 0) / 2);
});

test("изменение размеров шаблона передаётся вложенному фрейму", () => {
  const objects = fixture();
  syncSolutionFrameLayout(objects, "solution");
  objects[0].w = 1280;
  objects[0].h = 780;
  assert.equal(coupleSolutionTemplateResize(objects, "solution", 680), true);
  assert.equal(objects[1].w, 748);
  assert.equal(objects[1].h, 380);
});
