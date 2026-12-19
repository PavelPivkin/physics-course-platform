import { tests as seedTests, testForTopic as seedTestForTopic } from "../../data/tests.ts";
import type { TestDefinition } from "../../types/assessment.ts";

let current: TestDefinition[] = seedTests.map((test) => ({ ...test }));
let byId = new Map(current.map((test) => [test.id, test]));

export let publishedTests = current;
export let publishedTestById = byId;

export function hydratePublishedTests(tests: TestDefinition[]) {
  current = tests.map((test) => ({ ...test }));
  byId = new Map(current.map((test) => [test.id, test]));
  publishedTests = current;
  publishedTestById = byId;
  return current;
}

export function publishedTestForTopic(topicSlug: string): TestDefinition | undefined {
  return publishedTests.find((test) => test.showOnTopicPage !== false && test.topicIds.includes(topicSlug))
    ?? seedTestForTopic(topicSlug);
}

export function seedPublishedTests(): TestDefinition[] {
  return seedTests;
}
