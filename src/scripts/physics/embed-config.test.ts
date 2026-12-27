import assert from "node:assert/strict";
import test from "node:test";
import { capabilityForTool, parseBoardEmbedConfig } from "./embed-config.ts";

test("полная доска не включает симуляцию по умолчанию", () => {
  const config = parseBoardEmbedConfig(new URLSearchParams());
  assert.equal(config.embedded, false);
  assert.equal(config.capabilities.has("collaboration"), true);
  assert.equal(config.capabilities.has("objects"), true);
  assert.equal(config.capabilities.has("simulate"), false);
});

test("симуляция на полной доске включается явно", () => {
  assert.equal(parseBoardEmbedConfig(new URLSearchParams("simulate=1")).capabilities.has("simulate"), true);
  assert.equal(parseBoardEmbedConfig(new URLSearchParams("capabilities=simulate")).capabilities.has("simulate"), true);
});

test("embed-параметр не скрывает интерфейс при прямом открытии страницы", () => {
  const config = parseBoardEmbedConfig(new URLSearchParams("embed=1&chrome=none"), false);
  assert.equal(config.embedded, false);
  assert.equal(config.chrome, "full");
  assert.equal(config.capabilities.has("collaboration"), true);
  assert.equal(config.capabilities.has("simulate"), false);
});

test("встроенная доска принимает только известные возможности", () => {
  const config = parseBoardEmbedConfig(new URLSearchParams("embed=1&chrome=none&capabilities=panZoom,simulate,unknown&frame=demo&task=momentum-skater-recoil"));
  assert.equal(config.chrome, "none");
  assert.deepEqual([...config.capabilities], ["panZoom", "simulate"]);
  assert.equal(config.frameId, "demo");
  assert.equal(config.taskId, "momentum-skater-recoil");
  assert.equal(config.boardId, null);
});

test("встроенная доска может открыть сохранённую доску ученика", () => {
  const config = parseBoardEmbedConfig(new URLSearchParams("embed=1&chrome=none&capabilities=panZoom&board=board-1&frame=scheme"));
  assert.equal(config.boardId, "board-1");
  assert.equal(config.frameId, "scheme");
  assert.equal(config.taskId, null);
});

test("сопоставляет инструменты с возможностями embed-режима", () => {
  assert.equal(capabilityForTool("vector"), "forces");
  assert.equal(capabilityForTool("block"), "objects");
  assert.equal(capabilityForTool("pen"), "draw");
});

test("ластик и лассо доступны вместе с рисованием", () => {
  assert.equal(capabilityForTool("eraser"), "draw");
  assert.equal(capabilityForTool("lasso"), "draw");
});
