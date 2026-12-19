import type { BoardDocument } from "../scripts/physics/scene-storage.ts";

export type BoardRole = "owner" | "editor" | "viewer";
export interface SavedBoard {
  id: string;
  ownerId: string | null;
  title: string;
  taskId: string | null;
  /** Группа, которой принадлежит доска; `null` у личных досок. */
  groupId?: string | null;
  /** Домашняя работа, если доска принадлежит пункту ДЗ. */
  assignmentId?: string | null;
  assignmentItemId?: string | null;
  taskRevision: number | null;
  revision: number;
  role: BoardRole;
  updatedAt: string;
  document: BoardDocument;
}
export type BoardSummary = Omit<SavedBoard, "document">;
export interface BoardMember { userId: string; displayName: string; role: "editor" | "viewer" }
export interface BoardContact { userId: string; displayName: string }
export interface BoardLink { role: "viewer" | "editor" | null; token: string | null }
