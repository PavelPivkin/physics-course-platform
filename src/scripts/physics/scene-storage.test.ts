import assert from "node:assert/strict";
import test from "node:test";
import { createBoardDocument, readBoardInk, readBoardPayload, SCENE_FORMAT, SCENE_SCHEMA_VERSION, selectFrameObjects, serializeBoardDocument } from "./scene-storage.ts";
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
    { id: "surface-a", kind: "surface", color: "#fff", parentId: "frame-a" },
    { id: "body-a", kind: "block", color: "#fff", parentId: "surface-a" },
    { id: "force-a", kind: "vector", color: "#fff", parentId: "body-a" },
    { id: "frame-b", kind: "frame", color: "#fff" },
    { id: "body-b", kind: "ball", color: "#fff", parentId: "frame-b" },
  ];
  assert.deepEqual(selectFrameObjects(scene, "frame-a").map((object) => object.id), ["frame-a", "surface-a", "body-a", "force-a"]);
});

test("документ может содержать рукопись, а файл без неё остаётся валидным", () => {
  const ink = [{ id: "s1", pts: [0, 0, .5, 10, 10, .5] }];
  const document = createBoardDocument(objects, ink);
  assert.deepEqual(readBoardInk(document), ink);
  assert.equal(readBoardInk(createBoardDocument(objects)), null);
  assert.deepEqual(readBoardPayload(document), objects);
});

test("экспорт пишет штрихи по одному на строку и читается обратно", () => {
  const ink = [{ id: "s1", pts: [0, 0, .5, 10, 10, .5] }, { id: "s2", pts: [5, 5, .5] }];
  const text = serializeBoardDocument(createBoardDocument(objects, ink));
  const parsed = JSON.parse(text) as unknown;
  assert.deepEqual(readBoardInk(parsed), ink);
  assert.deepEqual(readBoardPayload(parsed), objects);
  assert.ok(text.split("\n").length < 40);
  assert.deepEqual(readBoardInk(JSON.parse(serializeBoardDocument(createBoardDocument(objects, [])))), []);
  assert.equal(readBoardInk(JSON.parse(serializeBoardDocument(createBoardDocument(objects)))), null);
});

test("мусор в поле рукописи отбрасывается", () => {
  const document = { ...createBoardDocument(objects), ink: [{ id: "x", pts: [1, 2] }, "строка", { id: "ok", pts: [1, 2, .5] }] };
  assert.deepEqual(readBoardInk(document)?.map((stroke) => stroke.id), ["ok"]);
});
