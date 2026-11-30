import assert from "node:assert/strict";
import test from "node:test";
import { sanitizeAvatar } from "../../../server/quiz-hub.mjs";
import { avatarItemById, avatarItems, avatarSlotLabels, avatarSlotOrder, defaultAvatar, itemsForSlot } from "../../data/avatarCatalog.ts";
import { sanitizePresenceAvatar } from "../../scripts/physics/board-presence.ts";
import { hexToHsl, hslToHex, lineColor, mixColors, noseColor, shadeColor } from "./avatarColor.ts";
import { createInitialState, normalizeState } from "./economy.ts";

test("цветной контур темнее и насыщеннее заливки, а не чёрный", () => {
  for (const fill of ["#f3c08e", "#e2873b", "#7a57b8", "#2f6cae", "#e6b44c"]) {
    const line = lineColor(fill);
    assert.ok(hexToHsl(line).l < hexToHsl(fill).l * 0.6, `${line} должен быть заметно темнее ${fill}`);
    assert.notEqual(line, "#000000");
    assert.ok(hexToHsl(line).s > 0.15, `${line} сохраняет цвет`);
  }
});

test("нейтральные заливки получают тёплый коричневатый контур", () => {
  for (const neutral of ["#ffffff", "#cccccc"]) {
    const { h, s } = hexToHsl(lineColor(neutral));
    assert.ok(h > 15 && h < 45, neutral);
    assert.ok(s > 0.1, neutral);
  }
});

test("тень темнее света, нос краснее кожи, смешивание краёв возвращает исходные цвета", () => {
  const skin = "#f3c08e";
  assert.ok(hexToHsl(shadeColor(skin).shade).l < hexToHsl(skin).l);
  assert.ok(hexToHsl(noseColor(skin)).h < hexToHsl(skin).h + 1);
  assert.equal(mixColors("#000000", "#ffffff", 0), "#000000");
  assert.equal(mixColors("#000000", "#ffffff", 1), "#ffffff");
  assert.equal(hslToHex(hexToHsl("#3b6fd4")).length, 7);
});

test("каждый слот аватара есть в редакторе и имеет предметы, а по умолчанию надет бесплатный предмет", () => {
  const slots = Object.keys(defaultAvatar).sort();
  assert.deepEqual([...avatarSlotOrder].sort(), slots);
  assert.deepEqual(Object.keys(avatarSlotLabels).sort(), slots);
  for (const slot of avatarSlotOrder) {
    assert.ok(itemsForSlot(slot).length > 0, `в слоте ${slot} нет предметов`);
    const item = avatarItemById.get(defaultAvatar[slot]);
    assert.equal(item?.slot, slot);
    assert.equal(item?.acquisition.kind, "free", `${defaultAvatar[slot]} должен быть бесплатным`);
  }
  assert.equal(new Set(avatarItems.map((item) => item.id)).size, avatarItems.length, "идентификаторы уникальны");
});

test("цвета кожи и волос заданы hex-значением", () => {
  for (const item of [...itemsForSlot("skinTone"), ...itemsForSlot("hairColor")]) {
    assert.match(item.color ?? "", /^#[0-9a-f]{6}$/i, item.id);
  }
});

test("старый сохранённый аватар без новых слотов дополняется значениями по умолчанию", () => {
  const initial = createInitialState(new Date("2026-11-28T12:00:00"));
  const legacy = { ...initial, avatar: { skinTone: "skin-3", hairStyle: "hair-long", hairColor: "hc-red", outfit: "outfit-hoodie", background: "bg-navy" } };
  const restored = normalizeState(JSON.parse(JSON.stringify(legacy)), new Date("2026-11-28T12:00:00"));
  assert.equal(restored.avatar.skinTone, "skin-3");
  assert.equal(restored.avatar.hairStyle, "hair-long");
  assert.equal(restored.avatar.headShape, defaultAvatar.headShape);
  assert.equal(restored.avatar.nose, defaultAvatar.nose);
  assert.equal(restored.avatar.outfit, defaultAvatar.outfit, "несуществующий предмет заменяется бесплатным");
  assert.equal(restored.avatar.background, defaultAvatar.background);
});

test("сервер и доска принимают от клиента ровно те слоты, что есть в каталоге", () => {
  const full = Object.fromEntries(Object.keys(defaultAvatar).map((slot) => [slot, "x-1"]));
  assert.deepEqual(Object.keys(sanitizeAvatar(full)).sort(), Object.keys(defaultAvatar).sort());
  assert.deepEqual(Object.keys(sanitizePresenceAvatar(full)).sort(), Object.keys(defaultAvatar).sort());
});

test("рамка концентрична обрезке: внешний край рамки лежит на краю фона", async () => {
  const { AVATAR_VIEW, CARD_RADIUS, CIRCLE_RADIUS, ringGeometry } = await import("./avatarGeometry.ts");
  for (const width of [2, 4, 7, 8]) {
    const center = width / 2;
    const card = ringGeometry("card", center);
    assert.equal(card.kind, "rect");
    if (card.kind === "rect") {
      assert.equal(card.offset - width / 2, 0, "внешний край рамки совпадает с краем фона");
      assert.equal(card.size + 2 * card.offset, AVATAR_VIEW);
      assert.equal(card.rx + width / 2, CARD_RADIUS, "внешнее скругление рамки равно скруглению фона");
    }
    const circle = ringGeometry("circle", center);
    assert.equal(circle.kind === "circle" && circle.r + width / 2, CIRCLE_RADIUS);
  }
  const inner = ringGeometry("card", 10);
  assert.ok(inner.kind === "rect" && inner.rx === CARD_RADIUS - 10, "внутренние кольца сохраняют концентричность");
});
