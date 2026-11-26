import assert from "node:assert/strict";
import test from "node:test";
import { filterUnitSuggestions } from "./unit-catalog.ts";

test("фильтрует единицы по обозначению и полному названию", () => {
  assert.equal(filterUnitSuggestions("кН")[0]?.symbol, "кН");
  assert.equal(filterUnitSuggestions("микроампер")[0]?.symbol, "мкА");
});

test("не показывает список единиц до начала ввода", () => {
  assert.deepEqual(filterUnitSuggestions(""), []);
});
