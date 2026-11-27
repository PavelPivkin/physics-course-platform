import assert from "node:assert/strict";
import test from "node:test";
import { INK_LIMITS, type InkStroke } from "./ink-model.ts";
import { chunkStrokes, InkHistory, InkStateAssembler, InkStore, normalizeInkOp, parseInk, pointInPolygon, serializeInk, type InkOp } from "./ink-store.ts";

const stroke = (id: string, points: Array<[number, number]>): InkStroke => ({ id, pts: points.flatMap(([x, y]) => [x, y, .5]) });

test("добавление, удаление и перемещение возвращают обратные операции", () => {
  const store = new InkStore();
  const undoAdd = store.apply({ type: "add", strokes: [stroke("a", [[0, 0], [10, 10]]), stroke("b", [[20, 20], [30, 30]])] });
  assert.equal(store.size, 2);
  assert.deepEqual(undoAdd, { type: "remove", ids: ["a", "b"] });

  const undoMove = store.apply({ type: "move", ids: ["a"], dx: 5, dy: -5 });
  assert.deepEqual(store.get("a")?.pts, [5, -5, .5, 15, 5, .5]);
  assert.deepEqual(undoMove, { type: "move", ids: ["a"], dx: -5, dy: 5 });

  const undoRemove = store.apply({ type: "remove", ids: ["b"] });
  assert.equal(store.size, 1);
  assert.equal(undoRemove?.type, "add");
  store.apply(undoRemove!);
  assert.equal(store.size, 2);
});

test("повторное добавление того же штриха и пустые операции ничего не меняют", () => {
  const store = new InkStore();
  store.apply({ type: "add", strokes: [stroke("a", [[0, 0]])] });
  const version = store.version;
  assert.equal(store.apply({ type: "add", strokes: [stroke("a", [[1, 1]])] }), null);
  assert.equal(store.apply({ type: "remove", ids: ["нет"] }), null);
  assert.equal(store.apply({ type: "move", ids: ["a"], dx: 0, dy: 0 }), null);
  assert.equal(store.version, version);
});

test("число штрихов ограничено", () => {
  const store = new InkStore();
  const many = Array.from({ length: INK_LIMITS.strokes + 10 }, (_, index) => stroke(`s${index}`, [[index, 0]]));
  store.apply({ type: "add", strokes: many });
  assert.equal(store.size, INK_LIMITS.strokes);
});

test("перемещение создаёт новые объекты штрихов и сбрасывает кэш границ", () => {
  const store = new InkStore();
  store.apply({ type: "add", strokes: [stroke("a", [[0, 0], [10, 10]])] });
  const before = store.get("a")!;
  assert.deepEqual(store.boundsOf(before), { left: 0, top: 0, right: 10, bottom: 10 });
  store.apply({ type: "move", ids: ["a"], dx: 100, dy: 0 });
  assert.notEqual(store.get("a"), before);
  assert.deepEqual(store.boundsOf(store.get("a")!), { left: 100, top: 0, right: 110, bottom: 10 });
});

test("запрос по области и ластик находят нужные штрихи", () => {
  const store = new InkStore();
  store.apply({ type: "add", strokes: [stroke("near", [[0, 0], [100, 0]]), stroke("far", [[1000, 1000], [1100, 1000]])] });
  assert.deepEqual(store.query({ left: -10, top: -10, right: 200, bottom: 10 }).map((item) => item.id), ["near"]);
  assert.deepEqual(store.hitCircle(50, 3, 6), ["near"]);
  assert.deepEqual(store.hitCircle(50, 3, 6, new Set(["near"])), []);
});

test("лассо выбирает штрихи, лежащие внутри контура", () => {
  const store = new InkStore();
  store.apply({ type: "add", strokes: [
    stroke("inside", [[20, 20], [40, 40], [60, 20]]),
    stroke("outside", [[300, 300], [320, 320]]),
    stroke("half", [[50, 50], [60, 60], [200, 200], [210, 210]]),
  ] });
  const polygon = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
  assert.deepEqual(store.selectInPolygon(polygon), ["inside"]);
  assert.deepEqual(store.selectInPolygon(polygon.slice(0, 2)), []);
  assert.equal(pointInPolygon(50, 50, polygon), true);
  assert.equal(pointInPolygon(150, 50, polygon), false);
});

test("границы набора штрихов", () => {
  const store = new InkStore();
  store.apply({ type: "add", strokes: [stroke("a", [[10, 20], [30, 5]]), stroke("b", [[-4, 40]])] });
  assert.deepEqual(store.boundsOfIds(["a", "b"]), { left: -4, top: 5, right: 30, bottom: 40 });
  assert.equal(store.boundsOfIds(["нет"]), null);
});

test("история отменяет и повторяет операции, новое действие сбрасывает «повтор»", () => {
  const store = new InkStore();
  const history = new InkHistory();
  const add: InkOp = { type: "add", strokes: [stroke("a", [[0, 0], [5, 5]])] };
  history.record(add, store.apply(add)!);
  assert.equal(store.size, 1);
  assert.deepEqual(history.undo(store), { type: "remove", ids: ["a"] });
  assert.equal(store.size, 0);
  assert.equal(history.redo(store)?.type, "add");
  assert.equal(store.size, 1);
  history.undo(store);
  history.clearFuture();
  assert.equal(history.redo(store), null);
  assert.equal(new InkHistory().undo(store), null);
});

test("сетевые операции проходят проверку", () => {
  assert.equal(normalizeInkOp(null), null);
  assert.equal(normalizeInkOp({ type: "drop" }), null);
  assert.deepEqual(normalizeInkOp({ type: "remove", ids: ["a", 5, ""] }), { type: "remove", ids: ["a"] });
  assert.equal(normalizeInkOp({ type: "remove", ids: [] }), null);
  assert.equal(normalizeInkOp({ type: "move", ids: ["a"], dx: "1", dy: 0 }), null);
  assert.deepEqual(normalizeInkOp({ type: "move", ids: ["a"], dx: 1, dy: 2 }), { type: "move", ids: ["a"], dx: 1, dy: 2 });
  assert.equal(normalizeInkOp({ type: "add", strokes: [{ pts: "мусор" }] }), null);
  assert.equal(normalizeInkOp({ type: "add", strokes: [{ id: "x", pts: [1, 2, .5] }] })?.type, "add");
});

test("полное состояние делится на пачки и собирается обратно", () => {
  const strokes = Array.from({ length: 50 }, (_, index) => stroke(`s${index}`, Array.from({ length: 30 }, (_, i) => [i, index] as [number, number])));
  const chunks = chunkStrokes(strokes, 3000);
  assert.ok(chunks.length > 3);
  assert.equal(chunks.flat().length, 50);
  assert.deepEqual(chunkStrokes([], 100), [[]]);

  const assembler = new InkStateAssembler();
  let result: InkStroke[] | null = null;
  chunks.forEach((part, index) => {
    result = assembler.accept({ part: index, total: chunks.length, strokes: part });
    if (index < chunks.length - 1) assert.equal(result, null);
  });
  assert.equal((result as InkStroke[] | null)?.length, 50);
});

test("сборщик отбрасывает пачки, пришедшие не по порядку", () => {
  const assembler = new InkStateAssembler();
  assert.equal(assembler.accept({ part: 1, total: 3, strokes: [] }), null);
  assert.equal(assembler.accept({ part: 0, total: 2, strokes: [] }), null);
  assert.equal(assembler.accept({ part: 5, total: 2, strokes: [] }), null);
  assert.deepEqual(assembler.accept({ part: 0, total: 1, strokes: [{ id: "a", pts: [1, 2, .5] }] })?.map((item) => item.id), ["a"]);
});

test("сохранение и чтение из хранилища устойчивы к мусору", () => {
  const strokes = [stroke("a", [[1, 2], [3, 4]])];
  assert.deepEqual(parseInk(serializeInk(strokes)), strokes);
  assert.deepEqual(parseInk(null), []);
  assert.deepEqual(parseInk("не json"), []);
  assert.deepEqual(parseInk(JSON.stringify({ version: 2, strokes })), []);
});

test("замена содержимого обратима и не принимается из сети", () => {
  const store = new InkStore();
  store.apply({ type: "add", strokes: [stroke("a", [[0, 0], [5, 5]])] });
  const op: InkOp = { type: "replace", strokes: [stroke("b", [[1, 1], [2, 2]])] };
  const inverse = store.apply(op);
  assert.deepEqual(store.all().map((item) => item.id), ["b"]);
  assert.ok(inverse);
  store.apply(inverse);
  assert.deepEqual(store.all().map((item) => item.id), ["a"]);
  assert.equal(new InkStore().apply({ type: "replace", strokes: [] }), null);
  assert.equal(normalizeInkOp({ type: "replace", strokes: [] }), null);
});
