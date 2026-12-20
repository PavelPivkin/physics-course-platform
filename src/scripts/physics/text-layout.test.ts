import assert from "node:assert/strict";
import test from "node:test";
import { fitBoardText, layoutBoardText } from "./text-layout.ts";

test("длинная строка увеличивает ширину текстовой рамки", () => {
  const short = fitBoardText("да");
  const long = fitBoardText("да, это уже заметно более длинная строка");
  assert.ok(long.w > short.w);
  assert.equal(long.h, short.h);
});

test("перевод строки и упор в зафиксированную ширину увеличивают высоту", () => {
  const one = fitBoardText("строка");
  const two = fitBoardText("строка\nещё");
  assert.ok(two.h > one.h);

  const phrase = "очень длинная строка без заранее заданного переноса";
  const free = fitBoardText(phrase);
  const locked = fitBoardText(phrase, 80);
  assert.ok(locked.h > free.h);
  assert.equal(locked.w, 80);
});

test("перевод строки в конце добавляет одну пустую строку", () => {
  assert.equal(layoutBoardText("строка").lines.length, 1);
  assert.equal(layoutBoardText("строка\nещё").lines.length, 2);
  assert.equal(layoutBoardText("строка\nещё\n").lines.length, 3);
  assert.equal(layoutBoardText("строка\n").lines.length, 2);
});

test("удаление символов уменьшает рамку вслед за текстом", () => {
  const long = fitBoardText("длинная подпись на доске");
  const short = fitBoardText("да");
  assert.ok(short.w < long.w);

  const lockedLong = fitBoardText("длинная подпись на доске", 90);
  const lockedShort = fitBoardText("да", 90);
  assert.equal(lockedShort.w, 90);
  assert.ok(lockedShort.h < lockedLong.h);
});
