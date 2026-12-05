import { topicGroups, topics } from "../../data/catalog.ts";
import { graphNodeById, graphNodes, type GraphLaneId } from "../../data/intensiveGraph.ts";
import { boardTasks } from "../../data/ogeModules.ts";
import { questionBank } from "../../data/questionBank.ts";

/** Разделы отчёта родителю — те же, что на карте тем; «Это база» сокращаем до «База». */
export const PARENT_SECTIONS = topicGroups.map((group) => ({
  id: group.id,
  title: group.id === "foundation" ? "База" : group.title,
}));

type ParentSectionId = (typeof PARENT_SECTIONS)[number]["id"];

const titleById = new Map(PARENT_SECTIONS.map((section) => [section.id, section.title]));

const groupByTopic = new Map<string, ParentSectionId>();
for (const group of topicGroups) {
  for (const slug of group.topicSlugs) groupByTopic.set(slug, group.id);
}

const LANE_GROUP: Partial<Record<GraphLaneId, ParentSectionId>> = {
  foundation: "foundation",
  mechanics: "mechanics",
  thermal: "thermal",
  electro: "electromagnetism",
};

const MODULE_GROUP: Record<string, ParentSectionId> = {
  math: "foundation",
  si: "foundation",
  thermal: "thermal",
  friction: "mechanics",
};

/** Подписи тренажёров и смешанных узлов, которых нет в каталоге тем. */
const EXTRA_SKILLS: Record<string, ParentSectionId> = {
  "Величины и единицы": "foundation",
  "Задание №1: классификация понятий": "foundation",
  "Задание №1 ОГЭ": "foundation",
  "Сборка формул": "foundation",
  "Построение изображения": "optics",
  "Расчёт цепи": "electromagnetism",
};

function groupOfTopic(slug: string | undefined): ParentSectionId | undefined {
  return slug ? groupByTopic.get(slug) : undefined;
}

function groupOfNode(nodeId: string | undefined): ParentSectionId | undefined {
  if (!nodeId) return undefined;
  const node = graphNodeById.get(nodeId);
  if (!node) return undefined;
  return groupOfTopic(node.topicSlug) ?? LANE_GROUP[node.lane];
}

function setSkill(map: Map<string, ParentSectionId>, skill: string, id: ParentSectionId | undefined) {
  if (!skill || !id || map.has(skill)) return;
  map.set(skill, id);
}

function buildSkillMap(): Map<string, ParentSectionId> {
  const map = new Map<string, ParentSectionId>();
  for (const [skill, id] of Object.entries(EXTRA_SKILLS)) setSkill(map, skill, id);
  for (const node of graphNodes) {
    const id = groupOfTopic(node.topicSlug) ?? LANE_GROUP[node.lane];
    for (const skill of node.skills) setSkill(map, skill, id);
  }
  for (const question of questionBank) {
    setSkill(map, question.skill, groupOfNode(question.node) ?? groupOfTopic(question.topicIds[0]));
  }
  for (const topic of topics) {
    const id = groupOfTopic(topic.slug);
    for (const skill of topic.skills) setSkill(map, skill, id);
  }
  for (const task of boardTasks) setSkill(map, task.skill, MODULE_GROUP[task.module]);
  return map;
}

const skillToSection = buildSkillMap();

/** Суммирует попытки по разделам курса. Незнакомые навыки в отчёт не попадают. */
export function accuracyByParentSection(skills: Record<string, { correct: number; total: number }>): Array<{ skill: string; correct: number; total: number }> {
  const buckets = new Map<ParentSectionId, { correct: number; total: number }>();
  for (const [skill, record] of Object.entries(skills)) {
    const id = skillToSection.get(skill);
    if (!id || !record.total) continue;
    const bucket = buckets.get(id) ?? { correct: 0, total: 0 };
    bucket.correct += record.correct;
    bucket.total += record.total;
    buckets.set(id, bucket);
  }
  return PARENT_SECTIONS.flatMap((section) => {
    const bucket = buckets.get(section.id);
    if (!bucket?.total) return [];
    return [{ skill: titleById.get(section.id) ?? section.title, correct: bucket.correct, total: bucket.total }];
  });
}
