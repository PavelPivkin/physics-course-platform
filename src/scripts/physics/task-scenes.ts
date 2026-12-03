import { boardTaskById } from "../../data/boardTasks.ts";
import { createGuidedFrictionDemo } from "./task-solution-demo.ts";
import { createBoardDocument } from "./scene-storage.ts";
import type { BoardObject } from "./model.ts";

export function createTaskDocument(taskId: string | null, idFactory = () => crypto.randomUUID()) {
  if (!taskId) return createBoardDocument([], []);
  const task = boardTaskById.get(taskId);
  if (!task?.scene) throw new Error("Задача недоступна для доски");
  const objects: BoardObject[] = task.scene === "friction-spring" ? createGuidedFrictionDemo(idFactory) : [{
    id: idFactory(), kind: "task-card", label: task.title, text: task.statement,
    color: "#ffffff", x: 600, y: 220, w: 900, h: 240,
  }];
  return createBoardDocument(objects, []);
}
