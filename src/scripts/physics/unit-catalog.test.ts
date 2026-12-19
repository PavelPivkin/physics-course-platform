import assert from "node:assert/strict";
import test from "node:test";
import { filterUnitSuggestions } from "./unit-catalog.ts";

test("фильтрует единицы по обозначению и полному названию", () => {
  assert.equal(filterUnitSuggestions("кН")[0]?.symbol, "кН");
  assert.equal(filterUnitSuggestions("микроампер")[0]?.symbol, "мкА");
});

test("находит тысячу километров по записи из условия", () => {
  assert.equal(filterUnitSuggestions("тыс")[0]?.symbol, "тыс. км");
  assert.equal(filterUnitSuggestions("тыс.км")[0]?.symbol, "тыс. км");
  assert.equal(filterUnitSuggestions("тысяча километров")[0]?.symbol, "тыс. км");
  assert.equal(filterUnitSuggestions("км")[0]?.symbol, "км");
});

test("не показывает список единиц до начала ввода", () => {
  assert.deepEqual(filterUnitSuggestions(""), []);
});
