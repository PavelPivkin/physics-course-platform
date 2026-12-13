import assert from "node:assert/strict";
import test from "node:test";
import { boardLibraryView } from "../../lib/boards/library.ts";
import type { BoardSummary } from "../../types/boards.ts";

const board = (id: string, role: BoardSummary["role"]): BoardSummary => ({
  id, role, ownerId: role === "owner" ? "me" : "other", title: id,
  taskId: null, taskRevision: null, revision: 1, updatedAt: "2026-12-03T00:00:00Z",
});
const owned = board("own", "owner"), editor = board("edit", "editor"), viewer = board("view", "viewer");

test("каталог досок: пустому списку переключатель не нужен", () => {
  assert.deepEqual(boardLibraryView([], "all"), { hasFilters: false, activeFilter: "all", visibleBoards: [] });
});
test("каталог досок: одна категория скрывает переключатель и не теряется из-за старого фильтра", () => {
  assert.deepEqual(boardLibraryView([owned], "shared"), { hasFilters: false, activeFilter: "all", visibleBoards: [owned] });
  assert.deepEqual(boardLibraryView([editor, viewer], "owned").visibleBoards, [editor, viewer]);
  assert.equal(boardLibraryView([editor, viewer], "all").hasFilters, false);
});
test("каталог досок: доступные мне — доски других владельцев с любой ролью доступа", () => {
  const boards = [viewer, owned, editor];
  assert.equal(boardLibraryView(boards, "all").hasFilters, true);
  assert.deepEqual(boardLibraryView(boards, "all").visibleBoards, boards);
  assert.deepEqual(boardLibraryView(boards, "owned").visibleBoards, [owned]);
  assert.deepEqual(boardLibraryView(boards, "shared").visibleBoards, [viewer, editor]);
  assert.deepEqual(boards, [viewer, owned, editor]);
});

test("каталог досок: поиск по словам учитывает регистр, пробелы и ё", () => {
  const lesson = { ...owned, title: "Подъём тела — урок 12" };
  assert.deepEqual(boardLibraryView([lesson, editor], "all", { query: "  УРОК   подъем " }).visibleBoards, [lesson]);
  assert.deepEqual(boardLibraryView([lesson], "all", { query: "рычаг" }).visibleBoards, []);
  assert.deepEqual(boardLibraryView([lesson], "all", { query: "  " }).visibleBoards, [lesson]);
});

test("каталог досок: поиск работает внутри категории; исчезнувшая категория не прячет результат", () => {
  const mine = { ...owned, title: "Силы — урок" };
  const shared = { ...viewer, title: "Силы — домашняя работа" };
  assert.deepEqual(boardLibraryView([mine, shared], "shared", { query: "силы" }).visibleBoards, [shared]);
  assert.deepEqual(boardLibraryView([mine], "shared", { query: "силы" }).visibleBoards, [mine]);
});

test("каталог досок: недавние идут первыми без изменения исходного списка", () => {
  const recent = { ...editor, updatedAt: "2026-12-13T10:00:00Z" };
  const sameDay = { ...viewer, updatedAt: "2026-12-13T09:00:00Z" };
  const items = [owned, sameDay, recent];
  assert.deepEqual(boardLibraryView(items, "all", { sort: "updated" }).visibleBoards, [recent, sameDay, owned]);
  assert.deepEqual(items, [owned, sameDay, recent]);
});

test("каталог досок: сортировка названий естественная для русских слов и номеров уроков", () => {
  const tenth = { ...owned, title: "Урок 10" };
  const second = { ...editor, title: "Урок 2" };
  const first = { ...viewer, title: "Архимедова сила" };
  assert.deepEqual(boardLibraryView([tenth, second, first], "all", { sort: "title" }).visibleBoards, [first, second, tenth]);
});
