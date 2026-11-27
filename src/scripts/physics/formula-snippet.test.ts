import assert from "node:assert/strict";
import test from "node:test";
import { applySnippet } from "./formula-snippet.ts";

test("вставляет фрагмент в пустое поле и выделяет заглушку", () => {
  const result = applySnippet("", 0, 0, "\\frac{a}{b}", "a", 400);
  assert.equal(result.value, "\\frac{a}{b}");
  assert.equal(result.value.slice(result.selectionStart, result.selectionEnd), "a");
});

test("добавляет пробелы вокруг фрагмента только рядом с непробельными символами", () => {
  assert.equal(applySnippet("F=", 2, 2, "\\cdot", "", 400).value, "F= \\cdot");
  assert.equal(applySnippet("F ", 2, 2, "\\cdot", "", 400).value, "F \\cdot");
  assert.equal(applySnippet("ab", 1, 1, "=", "", 400).value, "a = b");
});

test("заменяет выделенный текст и ставит курсор после вставки, если заглушки нет", () => {
  const result = applySnippet("F = ma", 4, 6, "\\rho", "", 400);
  assert.equal(result.value, "F = \\rho");
  assert.equal(result.selectionStart, result.value.length);
  assert.equal(result.selectionEnd, result.selectionStart);
});

test("не выходит за предел длины и за границы строки", () => {
  const result = applySnippet("abc", 99, 120, "\\Delta", "", 5);
  assert.equal(result.value.length, 5);
  assert.ok(result.selectionStart <= result.value.length);
});
