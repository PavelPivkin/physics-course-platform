import assert from "node:assert/strict";
import test from "node:test";
import { LocalBoards } from "../../lib/boards/local.ts";
import { createTaskDocument } from "./task-scenes.ts";
import { boardTaskById, boardTasksForTopic } from "../../data/boardTasks.ts";
import { createBoardDocument, STORAGE_KEY } from "./scene-storage.ts";
import { INK_STORAGE_KEY, serializeInk } from "./ink/ink-store.ts";
import { normalizeTaskSolutionData } from "./task-solution-model.ts";

function storage() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
}

test("удаление скрывает доску, запрещает старые сохранения и позволяет начать задачу заново", () => {
  const store = storage();
  const local = new LocalBoards(store);
  const board = local.create({ taskId: "friction-spring" });
  local.delete(board.id);
  assert.equal(local.list().length, 0);
  assert.throws(() => local.read(board.id), /удалена/);
  assert.throws(() => local.save(board, board.document), /удалена/);
  const next = local.create({ taskId: "friction-spring" });
  assert.notEqual(next.id, board.id);
  assert.equal(local.create({ taskId: "friction-spring" }).id, next.id);
  assert.ok(JSON.parse(store.getItem(`physics-boards:guest:${board.id}`)!).document);
});

test("локальная statement-задача без сцены даёт только карточку, со сценой банка — guided-шаблон", () => {
  const local = new LocalBoards(storage());
  const bare = local.create({ taskId: "v2-21" });
  assert.deepEqual(bare.document.objects.map((object) => object.kind), ["task-card"]);
  const scene = createTaskDocument("v2-21", {
    mode: "guided",
    sceneKind: "statement",
    statement: "Ио и Ганимед",
    title: "Спутники",
    scene: {
      objects: [
        { id: "card", kind: "task-card", color: "#ffffff", label: "Спутники", text: "Ио и Ганимед", x: 760, y: 140, w: 1080, h: 200 },
        { id: "solution", kind: "solution-template", color: "#ffffff", label: "Решение", parentId: "card", x: 760, y: 640, w: 1080, h: 680, solution: normalizeTaskSolutionData({ mode: "guided", hints: ["Закон тяготения."] }) },
      ],
    },
  });
  const guided = new LocalBoards(storage()).create({
    taskId: "v2-21",
    scene,
    statement: "Ио и Ганимед",
    title: "Спутники",
    sceneKind: "statement",
    taskRevision: 3,
  });
  assert.ok(guided.document.objects.some((object) => object.kind === "solution-template" && object.solution?.mode === "guided"));
  assert.equal(guided.taskRevision, 3);
});

test("задача открывает подготовленное решение; повторный переход сохраняет работу", () => {
  const local = new LocalBoards(storage());
  const board = local.create({ taskId: "friction-spring" });
  assert.ok(board.document.objects.some((o) => o.kind === "solution-template" && o.solution?.mode === "guided"));
  const edited = createBoardDocument([...board.document.objects, { id: "note", kind: "text", color: "#ffffff", text: "Моё решение" }], [{ id: "pen", pts: [0, 0, .5, 10, 10, .5] }]);
  local.save(board, edited);
  assert.deepEqual(local.create({ taskId: "friction-spring" }).document, JSON.parse(JSON.stringify(edited)));
});

test("несколько досок и задач не перезаписывают объекты и рукопись друг друга", () => {
  const local = new LocalBoards(storage());
  const a = local.create({ taskId: "friction-spring" });
  const b = local.create({ taskId: "friction-01" });
  const c = local.create({ title: "Семинар" });
  const d = local.create({ title: "Домашняя работа" });
  assert.equal(new Set([a.id, b.id, c.id, d.id]).size, 4);
  local.save(b, createBoardDocument([], [{ id: "b", pts: [1, 1, .5] }]));
  assert.deepEqual(local.read(a.id).document, JSON.parse(JSON.stringify(a.document)));
  assert.equal(local.list().length, 4);
  assert.throws(() => local.save(b, b.document), /другой вкладке/);
});

test("прежняя сцена и рукопись копируются без удаления исходных данных", () => {
  const store = storage();
  const original = createBoardDocument([{ id: "old", kind: "text", color: "#ffffff", text: "Старое" }]);
  store.setItem(STORAGE_KEY, JSON.stringify(original));
  store.setItem(INK_STORAGE_KEY, serializeInk([{ id: "old-ink", pts: [0, 0, .5] }]));
  const board = new LocalBoards(store).create({ legacy: true });
  assert.deepEqual(board.document.objects, original.objects);
  assert.equal(board.document.ink?.length, 1);
  assert.equal(store.getItem(STORAGE_KEY), JSON.stringify(original));
});

test("семинар создаёт отдельную доску без шаблона и не затирает guided", () => {
  const local = new LocalBoards(storage());
  const guided = local.create({ taskId: "friction-spring" });
  const seminar = local.create({ taskId: "friction-spring", mode: "seminar" });
  assert.notEqual(seminar.id, guided.id);
  assert.ok(guided.document.objects.some((object) => object.kind === "solution-template"));
  assert.ok(!seminar.document.objects.some((object) => object.kind === "solution-template"));
  assert.ok(seminar.document.objects.some((object) => object.kind === "task-card"));
  assert.ok(seminar.document.objects.some((object) => object.kind === "frame"));
  assert.equal(local.create({ taskId: "friction-spring", mode: "seminar" }).id, seminar.id);
  assert.equal(local.create({ taskId: "friction-spring" }).id, guided.id);
});

test("неизвестная задача и неполная сцена не подменяются демонстрацией", () => {
  assert.throws(() => createTaskDocument("missing"), /недоступна/);
  assert.throws(() => new LocalBoards(storage()).read("local-missing"), /не найдена/);
  assert.equal(boardTasksForTopic("friction")[0].id, "friction-spring");
  const doc = createTaskDocument("friction-spring");
  assert.equal(doc.objects.find((o) => o.kind === "task-card")?.text, boardTaskById.get("friction-spring")?.statement);
});
