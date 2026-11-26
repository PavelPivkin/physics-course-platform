import type { BoardObject } from "./model.ts";

const finite = (value: number | undefined, fallback: number) => Number.isFinite(value) ? value as number : fallback;

export function attachTaskCardNear(objects: BoardObject[], movingId: string, threshold = 72) {
  const moving = objects.find((object) => object.id === movingId);
  if (!moving || !["task-card", "solution-template"].includes(moving.kind)) return false;
  if (moving.kind === "solution-template" && moving.parentId) return false;

  const cards = objects.filter((object) => object.kind === "task-card" && !objects.some((candidate) => candidate.kind === "solution-template" && candidate.parentId === object.id));
  const solutions = objects.filter((object) => object.kind === "solution-template" && !object.parentId);
  const pairs = moving.kind === "task-card"
    ? solutions.map((solution) => ({ card: moving, solution }))
    : cards.map((card) => ({ card, solution: moving }));
  const nearest = pairs.map((pair) => {
    const cardBottom = finite(pair.card.y, 0) + finite(pair.card.h, 180) / 2;
    const solutionTop = finite(pair.solution.y, 0) - finite(pair.solution.h, 680) / 2;
    const vertical = Math.abs(cardBottom - solutionTop);
    const horizontal = Math.abs(finite(pair.card.x, 0) - finite(pair.solution.x, 0));
    const horizontalLimit = Math.max(100, Math.min(finite(pair.card.w, 720), finite(pair.solution.w, 1080)) * .45);
    return { ...pair, vertical, horizontal, horizontalLimit, score: vertical + horizontal * .3 };
  }).filter((pair) => pair.vertical <= threshold && pair.horizontal <= pair.horizontalLimit).sort((a, b) => a.score - b.score)[0];
  if (!nearest) return false;

  nearest.solution.parentId = nearest.card.id;
  alignAttachedTaskCard(objects, nearest.solution.id);
  return true;
}

export function alignAttachedTaskCard(objects: BoardObject[], solutionId: string) {
  const solution = objects.find((object) => object.id === solutionId && object.kind === "solution-template");
  const card = objects.find((object) => object.id === solution?.parentId && object.kind === "task-card");
  if (!solution || !card) return false;
  card.x = finite(solution.x, 0);
  card.w = finite(solution.w, 1080);
  card.y = finite(solution.y, 0) - finite(solution.h, 680) / 2 - finite(card.h, 180) / 2;
  return true;
}

export function detachSolutionFromTask(objects: BoardObject[], solutionId: string) {
  const solution = objects.find((object) => object.id === solutionId && object.kind === "solution-template");
  if (!solution) return false;
  const parent = objects.find((object) => object.id === solution.parentId);
  if (parent?.kind !== "task-card") return false;
  solution.parentId = undefined;
  return true;
}
