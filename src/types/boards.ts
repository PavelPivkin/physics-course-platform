import type { BoardDocument } from "../scripts/physics/scene-storage.ts";

export type BoardRole = "owner" | "editor" | "viewer";
export interface SavedBoard {
  id: string;
  ownerId: string | null;
  title: string;
  taskId: string | null;
  taskRevision: number | null;
  revision: number;
  role: BoardRole;
  updatedAt: string;
  document: BoardDocument;
}
export type BoardSummary = Omit<SavedBoard, "document">;
export interface BoardMember { userId: string; displayName: string; role: "editor" | "viewer" }
