import type { BoardSummary } from "../../types/boards.ts";

export type BoardFilter = "all" | "owned" | "shared";
export type BoardSort = "updated" | "title";
export const boardFilters: { value: BoardFilter; label: string }[] = [
  { value: "all", label: "Все" },
  { value: "owned", label: "Созданные мной" },
  { value: "shared", label: "Доступные мне" },
];

export function boardLibraryView(boards: BoardSummary[], filter: BoardFilter, options: {
  query?: string;
  sort?: BoardSort;
} = {}) {
  const hasFilters = boards.some((board) => board.role === "owner")
    && boards.some((board) => board.role !== "owner");
  // Если одна категория исчезла после обновления, скрытый фильтр не прячет доски.
  const activeFilter = hasFilters ? filter : "all";
  const normalize = (value: string) => value.toLocaleLowerCase("ru").replaceAll("ё", "е");
  const words = normalize(options.query?.trim() ?? "").split(/\s+/).filter(Boolean);
  const visibleBoards = boards.filter((board) => (activeFilter === "all"
    || (activeFilter === "owned" ? board.role === "owner" : board.role !== "owner"))
    && words.every((word) => normalize(board.title).includes(word)));
  if (options.sort === "title") visibleBoards.sort((a, b) => a.title.localeCompare(b.title, "ru", { numeric: true }));
  if (options.sort === "updated") visibleBoards.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return { hasFilters, activeFilter, visibleBoards };
}
