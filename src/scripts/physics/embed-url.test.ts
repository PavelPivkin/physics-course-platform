import assert from "node:assert/strict";
import test from "node:test";
import { buildPhysicsBoardEmbedUrl } from "./embed-url.ts";

test("строит ссылку встроенной доски с учётом base path", () => {
  const url = buildPhysicsBoardEmbedUrl({
    baseUrl: "/physics-course-platform",
    scene: "boards/incline-demo.json",
    frameId: "incline-frame",
    chrome: "none",
    capabilities: ["panZoom", "simulate"],
  });
  assert.match(url, /^\/physics-course-platform\/canvas\/\?/);
  const query = new URLSearchParams(url.split("?")[1]);
  assert.equal(query.get("scene"), "/physics-course-platform/boards/incline-demo.json");
  assert.equal(query.get("frame"), "incline-frame");
  assert.equal(query.get("capabilities"), "panZoom,simulate");
});

test("строит ссылку на задачу без отдельного JSON-пресета", () => {
  const url = buildPhysicsBoardEmbedUrl({
    baseUrl: "/physics-course-platform/",
    taskId: "momentum-skater-recoil",
    capabilities: ["panZoom", "select", "edit"],
  });
  const query = new URLSearchParams(url.split("?")[1]);
  assert.equal(query.get("task"), "momentum-skater-recoil");
  assert.equal(query.has("scene"), false);
  assert.equal(query.get("capabilities"), "panZoom,select,edit");
});

test("строит ссылку на сохранённую доску и выбранный фрейм", () => {
  const url = buildPhysicsBoardEmbedUrl({
    baseUrl: "/",
    boardId: "board-1",
    frameId: "scheme",
    chrome: "none",
    capabilities: ["panZoom"],
  });
  const query = new URLSearchParams(url.split("?")[1]);
  assert.equal(query.get("board"), "board-1");
  assert.equal(query.get("frame"), "scheme");
  assert.equal(query.has("task"), false);
  assert.equal(query.has("scene"), false);
});
