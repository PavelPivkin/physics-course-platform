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
