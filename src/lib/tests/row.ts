import type { TheoryRef, VariablePool } from "../../types/assessment.ts";
import type { StoredTest, TestStatus } from "./types.ts";

export const TEST_COLUMNS = `id, revision, status, title, eyebrow, description, topic_ids, tags, section,
  show_on_topic_page, theory_ref, core_question_ids, variable_pools, pass_ratio, legacy_path,
  created_by, updated_by, created_at, updated_at, archived_at`;

export function rowToStoredTest(row: Record<string, unknown>): StoredTest {
  const theory = row.theory_ref && typeof row.theory_ref === "object" ? (row.theory_ref as TheoryRef) : { topicSlug: "" };
  return {
    id: String(row.id),
    revision: Number(row.revision),
    status: row.status as TestStatus,
    title: String(row.title),
    eyebrow: String(row.eyebrow ?? ""),
    description: String(row.description ?? ""),
    topicIds: Array.isArray(row.topic_ids) ? (row.topic_ids as string[]) : [],
    tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
    section: String(row.section),
    showOnTopicPage: row.show_on_topic_page !== false,
    theoryRef: theory,
    coreQuestionIds: Array.isArray(row.core_question_ids) ? (row.core_question_ids as string[]) : [],
    variablePools: Array.isArray(row.variable_pools) ? (row.variable_pools as VariablePool[]) : [],
    passRatio: Number(row.pass_ratio),
    legacyPath: row.legacy_path ? String(row.legacy_path) : undefined,
    createdBy: row.created_by ? String(row.created_by) : null,
    updatedBy: row.updated_by ? String(row.updated_by) : null,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at ? String(row.updated_at) : undefined,
    archivedAt: row.archived_at instanceof Date ? row.archived_at.toISOString() : row.archived_at ? String(row.archived_at) : row.archived_at === null ? null : undefined,
  };
}

export function testWriteParams(test: StoredTest, userId: string | null, archivedAt: string | null) {
  return [
    test.id,
    test.revision,
    test.status,
    test.title,
    test.eyebrow,
    test.description,
    test.topicIds,
    test.tags,
    test.section,
    test.showOnTopicPage !== false,
    JSON.stringify(test.theoryRef),
    test.coreQuestionIds,
    JSON.stringify(test.variablePools),
    test.passRatio,
    test.legacyPath ?? null,
    userId,
    archivedAt,
  ];
}

export const TEST_INSERT_SQL = `
  INSERT INTO tests (
    id, revision, status, title, eyebrow, description, topic_ids, tags, section,
    show_on_topic_page, theory_ref, core_question_ids, variable_pools, pass_ratio, legacy_path,
    created_by, updated_by, archived_at
  ) VALUES (
    $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13::jsonb,$14,$15,$16,$16,$17
  )`;

export const TEST_UPDATE_SQL = `
  UPDATE tests SET
    revision=$2, status=$3, title=$4, eyebrow=$5, description=$6, topic_ids=$7, tags=$8, section=$9,
    show_on_topic_page=$10, theory_ref=$11::jsonb, core_question_ids=$12, variable_pools=$13::jsonb,
    pass_ratio=$14, legacy_path=$15, updated_by=$16, archived_at=$17, updated_at=now()
  WHERE id=$1`;
