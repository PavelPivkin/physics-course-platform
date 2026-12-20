import assert from "node:assert/strict";
import test from "node:test";
import { MAX_EDGE_MARKERS, MAX_FIELD_BUBBLES, PARTICIPANT_COLORS, RemoteParticipants, TEACHER_COLOR, colorForSlot, limitOffscreen } from "./remote-participants.ts";

const member = (slot: number, name: string, role: "teacher" | "student" = "student", online = true) => ({ slot, userId: `u${slot}`, name, role, online });
const clock = () => { let value = 1000; return { now: () => value, advance: (ms: number) => { value += ms; } }; };

test("roster: identity comes from the server, own slot is excluded, leavers disappear, teacher is orange", () => {
  const time = clock(); const registry = new RemoteParticipants(time.now);
  registry.setRoster([member(0, "Ольга", "teacher"), member(1, "Я"), member(2, "Анна"), member(3, "Борис")], 1);
  assert.deepEqual(registry.slots().sort(), [0, 2, 3]);
  assert.equal(registry.identity(0)!.color, TEACHER_COLOR);
  assert.equal(registry.identity(2)!.color, PARTICIPANT_COLORS[2]);
  assert.equal(colorForSlot(5, "student"), colorForSlot(5, "student"), "цвет зависит только от слота: у всех клиентов одинаковый");
  registry.setRoster([member(0, "Ольга", "teacher"), member(1, "Я")], 1);
  assert.deepEqual(registry.slots(), [0]);
  // Слот перешёл к другому человеку: чужое состояние не наследуется.
  registry.apply(0, { k: "cur", x: 5, y: 5, d: 0, s: 0 });
  registry.setRoster([{ ...member(0, "Новый", "student"), userId: "other" }], 1);
  assert.equal(registry.frame().remotes[0].cursor, null);
});

test("cursor: smoothed between 15 Hz updates, fades after 10 s, trail has strokes", () => {
  const time = clock(); const registry = new RemoteParticipants(time.now);
  registry.setRoster([member(2, "Анна")], 1);
  registry.apply(2, { k: "cur", x: 0, y: 0, d: 0, s: 0 });
  time.advance(16); registry.frame();
  registry.apply(2, { k: "cur", x: 100, y: 0, d: 1, s: 1 });
  time.advance(16);
  const mid = registry.frame().remotes[0].cursor!;
  assert.ok(mid.x > 0 && mid.x < 100, "курсор плавно движется к цели");
  for (let index = 0; index < 60; index++) { time.advance(16); registry.frame(); }
  assert.ok(Math.abs(registry.frame().remotes[0].cursor!.x - 100) < 1);
  registry.apply(2, { k: "cur", x: 120, y: 10, d: 1, s: 0 });
  registry.apply(2, { k: "cur", x: 140, y: 10, d: 0, s: 0 });
  registry.apply(2, { k: "cur", x: 150, y: 20, d: 1, s: 0 });
  const trail = registry.frame().remotes[0].trail;
  assert.ok(trail.length >= 3 && trail.some((point, index) => index > 0 && point.breakBefore), "новый штрих разрывает след");
  time.advance(1300); assert.equal(registry.frame().remotes[0].trail.length, 0, "след угасает");
  time.advance(10_000); assert.equal(registry.frame().remotes[0].cursor, null, "через 10 с тишины курсор скрывается");
  registry.apply(2, { k: "cur", x: Infinity, y: 0, d: 0, s: 0 });
  assert.equal(registry.frame().remotes[0].cursor, null, "некорректные координаты игнорируются");
});

test("ink preview: deltas accumulate, a gap breaks the preview until the stroke ends, ttl expires", () => {
  const time = clock(); const registry = new RemoteParticipants(time.now);
  registry.setRoster([member(2, "Анна")], 1);
  registry.apply(2, { k: "ink", pts: [1, 2, 0.5, 3, 4, 0.5], from: 0, color: "#639bf2" });
  registry.apply(2, { k: "ink", pts: [5, 6, 0.5], from: 6 });
  assert.deepEqual(registry.frame().inks[0].points, [1, 2, 0.5, 3, 4, 0.5, 5, 6, 0.5]);
  assert.equal(registry.frame().inks[0].color, "#639bf2");
  registry.apply(2, { k: "ink", pts: [9, 9, 0.5], from: 30 });
  registry.apply(2, { k: "ink", pts: [7, 7, 0.5], from: 9 });
  assert.equal(registry.frame().inks[0].points.length, 9, "после пропуска кадров остаток не дописывается");
  registry.apply(2, { k: "ink", pts: null, from: 0 });
  assert.equal(registry.frame().inks.length, 0);
  registry.apply(2, { k: "ink", pts: [1, 1, 0.5], from: 0 });
  time.advance(4500); assert.equal(registry.frame().inks.length, 0);
  registry.apply(2, { k: "ink", pts: [1, 1, 0.5], from: 3 });
  assert.equal(registry.frame().inks.length, 0, "без начала штриха предпросмотра нет");
});

test("field bubbles: at most three newest; labels disambiguate duplicate names", () => {
  const time = clock(); const registry = new RemoteParticipants(time.now);
  registry.setRoster([member(0, "Ольга", "teacher"), member(2, "Анна"), member(3, "Анна"), member(4, "Борис"), member(5, "Вера")], 1);
  for (const slot of [0, 2, 3, 4, 5]) { registry.apply(slot, { k: "field", field: { objectId: "o", field: "f", row: "", value: String(slot) } }); time.advance(10); }
  const frame = registry.frame();
  assert.equal(frame.fields.length, MAX_FIELD_BUBBLES);
  assert.deepEqual(frame.fields.map((item) => item.slot), [5, 4, 3], "остаются самые свежие");
  assert.equal(frame.remotes.find((view) => view.slot === 0)!.label, "Учитель");
  registry.apply(5, { k: "field", field: null });
  assert.equal(registry.frame().fields.length, 3);
  time.advance(6000); assert.equal(registry.frame().fields.length, 0, "пузыри гаснут");
});

test("edge markers: only the most recent off-screen cursors are shown", () => {
  const views = [0, 1, 2, 3, 4, 5].map((slot) => ({ slot, label: String(slot), color: "#fff", cursor: { x: slot < 5 ? -50 : 10, y: 0 }, trail: [], speaking: false, lastAt: slot }));
  const limited = limitOffscreen(views, (point) => point.x < 0);
  assert.equal(limited.filter((view) => view.cursor).length, MAX_EDGE_MARKERS + 1, "три за краем плюс видимый");
  assert.deepEqual(limited.filter((view) => !view.cursor).map((view) => view.slot).sort(), [0, 1]);
  assert.ok(limited.find((view) => view.slot === 5)!.cursor, "видимые курсоры не скрываются");
});

test("pair mode: the single peer lives in slot 0 and legacy messages feed the same state", () => {
  const time = clock(); const registry = new RemoteParticipants(time.now);
  registry.setPeer({ name: "Борис", role: "participant" });
  registry.moveCursor(0, { x: 3, y: 4 }, true, true);
  registry.setInkFull(0, [1, 2, 0.5], undefined);
  registry.setField(0, { objectId: "o", field: "f", row: "", value: "x" });
  const frame = registry.frame();
  assert.deepEqual(frame.remotes[0].cursor, { x: 3, y: 4 }); assert.equal(frame.inks.length, 1); assert.equal(frame.fields.length, 1);
  registry.setPeer(null); assert.equal(registry.size, 0);
});
