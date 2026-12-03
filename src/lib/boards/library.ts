import type { BoardSummary } from "../../types/boards.ts";

export type BoardFilter = "all" | "owned" | "shared";
export const boardFilters: { value: BoardFilter; label: string }[] = [
  { value: "all", label: "Все" },
  { value: "owned", label: "Созданные мной" },
  { value: "shared", label: "Доступные мне" },
];

export function boardLibraryView(boards: BoardSummary[], filter: BoardFilter) {
  const hasFilters = boards.some((board) => board.role === "owner")
    && boards.some((board) => board.role !== "owner");
  // Если одна категория исчезла после обновления, скрытый фильтр не прячет доски.
  const activeFilter = hasFilters ? filter : "all";
  const visibleBoards = boards.filter((board) => activeFilter === "all"
    || (activeFilter === "owned" ? board.role === "owner" : board.role !== "owner"));
  return { hasFilters, activeFilter, visibleBoards };
}
