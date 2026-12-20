import type { BoardDocument } from "../../scripts/physics/scene-storage.ts";
import { applyBoardPatch, applyBoardPatchInPlace, checkPatchShape, diffBoard, indexBoard, type BoardPatch, type DocIndex } from "./operations.ts";

export type Proposal = { opId: string; patch: BoardPatch };
export type Snapshot = { document: BoardDocument; revision: number; seq: number; receipts: string[] };
export type Receipt = Proposal & { revision: number; seq: number };

export type ReplicaMode = "strict" | "group";

/**
 * Режим `strict` — прежний (двое: конфликт поля останавливает сессию, версии проверяются по `revision`).
 * Режим `group` — последняя запись по полю побеждает, проверяется только порядок `seq`, исключений при
 * перебазировании нет. Правка, которую сервер не смог применить, просто пропадает у автора после подтверждения.
 * В режиме `group` при отсутствии ожидающих правок `visible` ссылается на тот же объект, что и `confirmed`
 * (копия на каждую чужую правку слишком дорога), поэтому «что изменилось» берите из результата `committed`.
 *
 * Подтверждённая версия хранится отдельно от оптимистичных правок. Конфликт не стирает черновик.
 */
export class BoardReplica {
  readonly mode: ReplicaMode;
  private index: DocIndex | null = null;
  confirmed: BoardDocument;
  visible: BoardDocument;
  pending: Proposal[] = [];
  revision: number;
  seq = 0;
  recovery: BoardDocument | null = null;
  constructor(document: BoardDocument, revision: number, mode: ReplicaMode = "strict") {
    this.mode = mode;
    this.confirmed = structuredClone(document); this.visible = structuredClone(document); this.revision = revision;
  }
  change(document: BoardDocument): Proposal | null {
    if (this.recovery) return null;
    const patch = diffBoard(this.visible, document);
    if (!patch.length) return null;
    const op = { opId: crypto.randomUUID(), patch };
    this.pending.push(op); this.visible = structuredClone(document);
    return op;
  }
  snapshot(value: Snapshot) {
    this.confirmed = structuredClone(value.document); this.index = null; this.revision = value.revision; this.seq = value.seq;
    this.pending = this.pending.filter((op) => !value.receipts.includes(op.opId));
    this.rebase();
  }
  /** Правка убрана из ожидающих (сервер отклонил её или она не дала эффекта); `true`, если что-то изменилось. */
  settle(opId: string) {
    const before = this.pending.length;
    this.pending = this.pending.filter((op) => op.opId !== opId);
    if (this.pending.length === before) return false;
    this.rebase();
    return true;
  }
  /** Применяет подтверждение сервера. В режиме `group` возвращает эффективную операцию (что реально изменилось). */
  committed(value: Pick<Receipt, "opId" | "patch" | "seq"> & { revision?: number }): BoardPatch {
    if (value.seq <= this.seq) return [];
    if (this.mode === "group") {
      if (value.seq !== this.seq + 1) throw new Error("Нужна синхронизация версии доски");
      checkPatchShape(value.patch);
      this.index ||= indexBoard(this.confirmed);
      const effective = applyBoardPatchInPlace(this.confirmed, value.patch, this.index);
      this.seq = value.seq;
      this.pending = this.pending.filter((op) => op.opId !== value.opId);
      this.rebase();
      return effective;
    }
    if (value.revision === undefined) throw new Error("Нужна версия доски");
    if (value.seq !== this.seq + 1 || value.revision !== this.revision + 1) throw new Error("Нужна синхронизация версии доски");
    this.confirmed = applyBoardPatch(this.confirmed, value.patch); this.revision = value.revision; this.seq = value.seq;
    this.pending = this.pending.filter((op) => op.opId !== value.opId);
    this.rebase();
    return [];
  }
  private rebase() {
    if (this.mode === "group") {
      if (!this.pending.length) { this.visible = this.confirmed; return; }
      const next = structuredClone(this.confirmed), index = indexBoard(next);
      for (const op of this.pending) applyBoardPatchInPlace(next, op.patch, index);
      this.visible = next;
      return;
    }
    try {
      let next = this.confirmed;
      for (const op of this.pending) next = applyBoardPatch(next, op.patch);
      this.visible = next;
    } catch (error) { this.recovery = structuredClone(this.visible); throw error; }
  }
}
