import assert from "node:assert/strict";
import test from "node:test";
import { stickyPaletteTranslation } from "./sticky-palette.ts";

test("удерживает палитру блоков у нижнего края видимой области", () => {
  assert.equal(stickyPaletteTranslation(900, 1000, 700, 300), -300);
  assert.equal(stickyPaletteTranslation(500, 600, 700, 300), 0);
});

test("совмещает верх палитры с верхом первого пункта решения", () => {
  assert.equal(stickyPaletteTranslation(900, 1000, 100, 320), -580);
});
