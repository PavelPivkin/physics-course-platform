import { PhysicsScene, type BoardObject } from "./model.ts";
import { normalizeTaskSolutionLayout } from "./task-solution-model.ts";

const HEADER_HEIGHT = 58;
const HORIZONTAL_GAP = 16;
const VERTICAL_GAP = 12;
const BOTTOM_GAP = 18;
const MIN_FRAME_HEIGHT = 180;
const MAX_FRAME_HEIGHT = 1600;
const MIN_TEMPLATE_HEIGHT = 480;
const MAX_TEMPLATE_HEIGHT = 4800;

const finite = (value: number | undefined, fallback = 0) => Number.isFinite(value) ? value as number : fallback;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function solutionFrames(objects: BoardObject[], templateId: string) {
  return objects
    .filter((object) => object.kind === "frame" && object.parentId === templateId)
    .sort((a, b) => finite(a.y, 0) - finite(b.y, 0));
}

export function syncAllSolutionFrameLayouts(objects: BoardObject[]) {
  for (const template of objects.filter((object) => object.kind === "solution-template")) {
    syncSolutionFrameLayout(objects, template.id);
  }
}

export function syncSolutionFrameLayout(objects: BoardObject[], templateId: string) {
  const template = objects.find((object) => object.id === templateId && object.kind === "solution-template");
  const frames = solutionFrames(objects, templateId);
  if (!template || !frames.length) return false;

  const width = finite(template.w, 1080);
  let height = finite(template.h, 680);
  const layout = normalizeTaskSolutionLayout(template.solutionLayout, width, height);
  const siWidth = layout.siCollapsed ? 0 : layout.siWidth;
  const solutionLeft = finite(template.x) - width / 2 + layout.givenWidth + siWidth;
  const solutionWidth = width - layout.givenWidth - siWidth;
  const frameWidth = Math.max(240, solutionWidth - HORIZONTAL_GAP * 2);
  const requiredHeight = HEADER_HEIGHT + VERTICAL_GAP + frames.reduce((sum, frame) => sum + clamp(finite(frame.h, 460), MIN_FRAME_HEIGHT, MAX_FRAME_HEIGHT) + VERTICAL_GAP, 0) + BOTTOM_GAP;

  if (requiredHeight > height) {
    const nextHeight = clamp(requiredHeight, MIN_TEMPLATE_HEIGHT, MAX_TEMPLATE_HEIGHT);
    const delta = nextHeight - height;
    template.h = nextHeight;
    template.y = finite(template.y) + delta / 2;
    height = nextHeight;
    template.solutionLayout = normalizeTaskSolutionLayout(layout, width, height);
  }

  const scene = new PhysicsScene(objects);
  const top = finite(template.y) - height / 2;
  let cursor = top + HEADER_HEIGHT + VERTICAL_GAP;
  let changed = false;
  for (const frame of frames) {
    const availableHeight = Math.max(MIN_FRAME_HEIGHT, Math.min(MAX_FRAME_HEIGHT, top + height - BOTTOM_GAP - cursor));
    const frameHeight = clamp(finite(frame.h, 460), MIN_FRAME_HEIGHT, availableHeight);
    const nextX = solutionLeft + solutionWidth / 2;
    const nextY = cursor + frameHeight / 2;
    const dx = nextX - finite(frame.x), dy = nextY - finite(frame.y);
    if (dx || dy) {
      scene.translate([frame.id], dx, dy);
      changed = true;
    }
    if (finite(frame.w, 720) !== frameWidth || finite(frame.h, 460) !== frameHeight) changed = true;
    frame.w = frameWidth;
    frame.h = frameHeight;
    cursor += frameHeight + VERTICAL_GAP;
  }
  return changed;
}

export function coupleEmbeddedFrameResize(objects: BoardObject[], frameId: string, originalHeight: number) {
  const frame = objects.find((object) => object.id === frameId && object.kind === "frame");
  const template = objects.find((object) => object.id === frame?.parentId && object.kind === "solution-template");
  if (!frame || !template) return false;
  const requestedDelta = finite(frame.h, 460) - originalHeight;
  const previousTemplateHeight = finite(template.h, 680);
  const nextTemplateHeight = clamp(previousTemplateHeight + requestedDelta, MIN_TEMPLATE_HEIGHT, MAX_TEMPLATE_HEIGHT);
  const appliedDelta = nextTemplateHeight - previousTemplateHeight;
  template.h = nextTemplateHeight;
  template.y = finite(template.y) + appliedDelta / 2;
  frame.h = clamp(originalHeight + appliedDelta, MIN_FRAME_HEIGHT, MAX_FRAME_HEIGHT);
  syncSolutionFrameLayout(objects, template.id);
  return true;
}

export function coupleSolutionTemplateResize(objects: BoardObject[], templateId: string, originalHeight: number) {
  const template = objects.find((object) => object.id === templateId && object.kind === "solution-template");
  const frames = solutionFrames(objects, templateId);
  if (!template || !frames.length) return false;
  const deltaPerFrame = (finite(template.h, 680) - originalHeight) / frames.length;
  for (const frame of frames) frame.h = clamp(finite(frame.h, 460) + deltaPerFrame, MIN_FRAME_HEIGHT, MAX_FRAME_HEIGHT);
  syncSolutionFrameLayout(objects, templateId);
  return true;
}
