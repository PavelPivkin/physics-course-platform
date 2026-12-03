import type { BoardDocument } from "../../scripts/physics/scene-storage.ts";
import { applyBoardPatch, diffBoard, type BoardPatch } from "./operations.ts";

export type Proposal = { opId: string; patch: BoardPatch };
export type Snapshot = { document: BoardDocument; revision: number; seq: number; receipts: string[] };
export type Receipt = Proposal & { revision: number; seq: number };

/** Подтверждённая версия отдельно от оптимистичных правок. Конфликт не стирает черновик. */
export class BoardReplica {
  confirmed: BoardDocument;
  visible: BoardDocument;
  pending: Proposal[] = [];
  revision: number;
  seq = 0;
  recovery: BoardDocument | null = null;
  constructor(document: BoardDocument, revision: number) {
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
    this.confirmed = structuredClone(value.document); this.revision = value.revision; this.seq = value.seq;
    this.pending = this.pending.filter((op) => !value.receipts.includes(op.opId));
    this.rebase();
  }
  committed(value: Receipt) {
    if (value.seq <= this.seq) return;
    if (value.seq !== this.seq + 1 || value.revision !== this.revision + 1) throw new Error("Нужна синхронизация версии доски");
    this.confirmed = applyBoardPatch(this.confirmed, value.patch); this.revision = value.revision; this.seq = value.seq;
    this.pending = this.pending.filter((op) => op.opId !== value.opId);
    this.rebase();
  }
  private rebase() {
    try {
      let next = this.confirmed;
      for (const op of this.pending) next = applyBoardPatch(next, op.patch);
      this.visible = next;
    } catch (error) { this.recovery = structuredClone(this.visible); throw error; }
  }
}
