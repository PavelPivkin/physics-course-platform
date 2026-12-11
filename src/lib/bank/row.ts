import type { CatalogSectionId } from "../../data/catalogTaxonomy.ts";
import { DEFAULT_BANK_SOURCE, type BankItem, type BankKind, type BankStatus } from "./types.ts";

export function rowToBankItem(row: Record<string, unknown>): BankItem {
  return {
    id: String(row.id),
    kind: row.kind as BankKind,
    revision: Number(row.revision),
    status: row.status as BankStatus,
    title: String(row.title),
    statement: String(row.statement),
    explanation: String(row.explanation ?? ""),
    node: String(row.node ?? ""),
    sectionId: String(row.section_id) as CatalogSectionId,
    topicIds: Array.isArray(row.topic_ids) ? row.topic_ids as string[] : [],
    skillIds: Array.isArray(row.skill_ids) ? row.skill_ids as string[] : [],
    tags: Array.isArray(row.tags) ? row.tags as string[] : [],
    level: row.level == null ? undefined : Number(row.level) as 1 | 2 | 3,
    ogeTask: row.oge_task == null ? undefined : Number(row.oge_task),
    timeLimitSec: row.time_limit_sec == null ? undefined : Number(row.time_limit_sec),
    needsVisual: row.needs_visual === "graph" || row.needs_visual === "illustration" ? row.needs_visual : undefined,
    source: row.source && typeof row.source === "object" ? row.source as BankItem["source"] : DEFAULT_BANK_SOURCE,
    theoryRef: row.theory_ref && typeof row.theory_ref === "object" ? row.theory_ref as BankItem["theoryRef"] : undefined,
    typicalErrors: Array.isArray(row.typical_errors) ? row.typical_errors as string[] : [],
    inVariablePools: row.in_variable_pools !== false,
    payload: (row.payload ?? {}) as BankItem["payload"],
    variants: Array.isArray(row.variants) ? row.variants as BankItem["variants"] : undefined,
    sceneKind: row.scene_kind === "friction-spring" || row.scene_kind === "momentum-skater-recoil" || row.scene_kind === "statement"
      ? row.scene_kind
      : row.kind === "board" ? null : undefined,
    createdBy: row.created_by ? String(row.created_by) : null,
    updatedBy: row.updated_by ? String(row.updated_by) : null,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at ? String(row.updated_at) : undefined,
    archivedAt: row.archived_at instanceof Date ? row.archived_at.toISOString() : row.archived_at ? String(row.archived_at) : row.archived_at === null ? null : undefined,
  };
}

export function itemWriteParams(item: BankItem) {
  return [
    item.id,
    item.kind,
    item.revision,
    item.status,
    item.title,
    item.statement,
    item.explanation,
    item.node,
    item.sectionId,
    item.topicIds,
    item.skillIds,
    item.tags,
    item.level ?? null,
    item.ogeTask ?? null,
    item.timeLimitSec ?? null,
    item.needsVisual ?? null,
    JSON.stringify(item.source),
    item.theoryRef ? JSON.stringify(item.theoryRef) : null,
    item.typicalErrors,
    item.inVariablePools,
    JSON.stringify(item.payload),
    item.variants ? JSON.stringify(item.variants) : null,
    item.sceneKind ?? null,
  ];
}

export const ITEM_COLUMNS = `id, kind, revision, status, title, statement, explanation, node, section_id,
  topic_ids, skill_ids, tags, level, oge_task, time_limit_sec, needs_visual, source, theory_ref,
  typical_errors, in_variable_pools, payload, variants, scene_kind, created_by, updated_by,
  created_at, updated_at, archived_at`;

export const ITEM_INSERT_SQL = `INSERT INTO bank_items (
  id, kind, revision, status, title, statement, explanation, node, section_id,
  topic_ids, skill_ids, tags, level, oge_task, time_limit_sec, needs_visual, source, theory_ref,
  typical_errors, in_variable_pools, payload, variants, scene_kind, created_by, updated_by, archived_at
) VALUES (
  $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18::jsonb,$19,$20,$21::jsonb,$22::jsonb,$23,$24,$25,$26
)`;

/** UPDATE без created_by: набор параметров — `itemWriteParams` + [updated_by, archived_at]. */
export const ITEM_UPDATE_SQL = `UPDATE bank_items SET
  kind=$2, revision=$3, status=$4, title=$5, statement=$6, explanation=$7, node=$8, section_id=$9,
  topic_ids=$10, skill_ids=$11, tags=$12, level=$13, oge_task=$14, time_limit_sec=$15, needs_visual=$16,
  source=$17::jsonb, theory_ref=$18::jsonb, typical_errors=$19, in_variable_pools=$20, payload=$21::jsonb,
  variants=$22::jsonb, scene_kind=$23, updated_by=$24, archived_at=$25, updated_at=now()
 WHERE id=$1`;

export function itemUpdateParams(item: BankItem, userId: string | null, archivedAt: string | null) {
  return [...itemWriteParams(item), userId, archivedAt];
}

/** INSERT: `itemWriteParams` + [created_by, updated_by, archived_at]. */
export function itemInsertParams(item: BankItem, userId: string | null, archivedAt: string | null) {
  return [...itemWriteParams(item), userId, userId, archivedAt];
}
