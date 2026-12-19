import type { TestDefinition } from "../../types/assessment.ts";
import type { BankStatus } from "../bank/types.ts";

export const TEST_STATUSES = ["draft", "published", "archived"] as const;
export type TestStatus = BankStatus;

export interface StoredTest extends TestDefinition {
  revision: number;
  status: TestStatus;
  createdBy?: string | null;
  updatedBy?: string | null;
  createdAt?: string;
  updatedAt?: string;
  archivedAt?: string | null;
}

export interface TestsSnapshot {
  version: string;
  generatedAt: string;
  tests: TestDefinition[];
}

export function toTestDefinition(test: StoredTest | TestDefinition): TestDefinition {
  return {
    id: test.id,
    title: test.title,
    eyebrow: test.eyebrow,
    description: test.description,
    topicIds: test.topicIds,
    tags: test.tags,
    section: test.section,
    showOnTopicPage: test.showOnTopicPage,
    theoryRef: test.theoryRef,
    coreQuestionIds: test.coreQuestionIds,
    variablePools: test.variablePools,
    passRatio: test.passRatio,
    legacyPath: test.legacyPath,
  };
}
