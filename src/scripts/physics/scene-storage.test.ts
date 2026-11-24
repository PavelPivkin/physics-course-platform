import assert from "node:assert/strict";
import test from "node:test";
import { createBoardDocument, readBoardPayload, SCENE_FORMAT, SCENE_SCHEMA_VERSION, selectFrameObjects } from "./scene-storage.ts";
import type { BoardObject } from "./model.ts";

const objects: BoardObject[] = [{ id: "frame", kind: "frame", color: "#639bf2", x: 10, y: 20 }];

test("создаёт версионированный документ сцены", () => {
  const document = createBoardDocument(objects);
  assert.equal(document.format, SCENE_FORMAT);
  assert.equal(document.version, SCENE_SCHEMA_VERSION);
  assert.deepEqual(document.objects, objects);
});

test("читает документ текущей версии", () => {
  assert.deepEqual(readBoardPayload(createBoardDocument(objects)), objects);
});

test("отклоняет массив без envelope и несовместимые версии", () => {
  assert.throws(() => readBoardPayload(objects), /текущего формата/);
  assert.throws(() => readBoardPayload({ format: "other", version: 1, objects }), /Неизвестный формат/);
  assert.throws(() => readBoardPayload({ format: SCENE_FORMAT, version: SCENE_SCHEMA_VERSION + 1, objects }), /только версия схемы/);
  assert.throws(() => readBoardPayload({ format: SCENE_FORMAT, version: SCENE_SCHEMA_VERSION - 1, objects }), /только версия схемы/);
});

test("выбирает фрейм вместе со всеми вложенными объектами", () => {
  const scene: BoardObject[] = [
    { id: "frame-a", kind: "frame", color: "#fff" },
    { id: "body-a", kind: "block", color: "#fff", parentId: "frame-a" },
    { id: "force-a", kind: "vector", color: "#fff", parentId: "body-a" },
    { id: "frame-b", kind: "frame", color: "#fff" },
    { id: "body-b", kind: "ball", color: "#fff", parentId: "frame-b" },
  ];
  assert.deepEqual(selectFrameObjects(scene, "frame-a").map((object) => object.id), ["frame-a", "body-a", "force-a"]);
});
