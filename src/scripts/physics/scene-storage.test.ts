import assert from "node:assert/strict";
import test from "node:test";
import { createBoardDocument, parseBoardText, readBoardPayload, SCENE_FORMAT, SCENE_SCHEMA_VERSION } from "./scene-storage.ts";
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
  assert.deepEqual(parseBoardText(JSON.stringify(createBoardDocument(objects))), objects);
});

test("отклоняет массив без envelope и несовместимые версии", () => {
  assert.throws(() => readBoardPayload(objects), /текущего формата/);
  assert.throws(() => readBoardPayload({ format: "other", version: 1, objects }), /Неизвестный формат/);
  assert.throws(() => readBoardPayload({ format: SCENE_FORMAT, version: SCENE_SCHEMA_VERSION + 1, objects }), /только версия схемы/);
  assert.throws(() => readBoardPayload({ format: SCENE_FORMAT, version: SCENE_SCHEMA_VERSION - 1, objects }), /только версия схемы/);
});
