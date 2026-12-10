import { PhysicsScene, type BoardObject, type ResizeHandle } from "./model.ts";

export type SelectionHandle = "start" | "end" | ResizeHandle | "given-width" | "si-width";

export class SelectionController {
  private primary: string | null = null;
  private selected = new Set<string>();
  private activeHandle: SelectionHandle | null = null;
  private originalObject: BoardObject | null = null;
  private originalScene: BoardObject[] | null = null;
  private hasMoved = false;

  get primaryId() { return this.primary; }
  get ids(): ReadonlySet<string> { return this.selected; }
  get handle() { return this.activeHandle; }
  get dragOriginal() { return this.originalObject; }
  get dragSceneOriginal() { return this.originalScene; }
  get moved() { return this.hasMoved; }

  clear() {
    this.primary = null;
    this.selected.clear();
    this.endDrag();
  }

  replace(ids: Iterable<string>, primaryId?: string | null) {
    this.selected = new Set(ids);
    this.primary = primaryId !== undefined ? primaryId : [...this.selected].at(-1) || null;
    if (this.primary && !this.selected.has(this.primary)) this.primary = [...this.selected].at(-1) || null;
  }

  selectHit(targetId: string | null, additive: boolean) {
    if (additive && targetId) {
      if (this.selected.has(targetId)) this.selected.delete(targetId);
      else this.selected.add(targetId);
      this.primary = this.selected.has(targetId) ? targetId : [...this.selected].at(-1) || null;
      return;
    }
    if (targetId && this.selected.has(targetId)) {
      this.primary = targetId;
      return;
    }
    this.replace(targetId ? [targetId] : [], targetId);
  }

  beginDrag(targetId: string | null, handle: SelectionHandle | null, objects: BoardObject[], locked: boolean) {
    this.activeHandle = handle;
    this.originalObject = !locked && targetId ? structuredClone(objects.find((object) => object.id === targetId) || null) : null;
    this.originalScene = locked ? null : structuredClone(objects);
    this.hasMoved = false;
  }

  markMoved(distance: number) {
    if (!this.hasMoved && distance > 2) this.hasMoved = true;
    return this.hasMoved;
  }

  restoreDragScene() {
    return this.originalScene ? structuredClone(this.originalScene) : null;
  }

  endDrag() {
    this.activeHandle = null;
    this.originalObject = null;
    this.originalScene = null;
    this.hasMoved = false;
  }

  topLevel(scene: PhysicsScene) {
    return [...this.selected].filter((id) => {
      const object = scene.get(id);
      if (!object?.parentId) return true;
      if (object.kind === "rope" && ((object.sourceId && this.selected.has(object.sourceId)) || (object.targetId && this.selected.has(object.targetId)))) return false;
      if (object.kind === "spring" && object.targetId && this.selected.has(object.targetId)) return false;
      return !this.selected.has(object.parentId) && ![...this.selected].some((selectedId) => {
        const kind = scene.get(selectedId)?.kind;
        return (kind === "frame" || kind === "surface" || kind === "task-card" || kind === "solution-template") && scene.belongsToFrame(object, selectedId);
      });
    });
  }
}
