import { topicGroups, topics } from "./catalog.ts";

export type CatalogSectionId = "foundation" | "language" | "mechanics" | "thermal" | "electro" | "quantum" | "oge";
export type VisualNeed = "graph" | "illustration";

export interface CatalogSection {
  id: CatalogSectionId;
  title: string;
}

export const catalogSections: CatalogSection[] = [
  { id: "foundation", title: "Основа" },
  { id: "language", title: "Язык физики" },
  { id: "mechanics", title: "Механические" },
  { id: "thermal", title: "Тепловые" },
  { id: "electro", title: "Электромагнитные" },
  { id: "quantum", title: "Квантовые" },
  { id: "oge", title: "ОГЭ" },
];

export const catalogSectionById = new Map(catalogSections.map((section) => [section.id, section]));
export const topicBySlug = new Map(topics.map((topic) => [topic.slug, topic]));

const SECTION_BY_GROUP: Record<string, CatalogSectionId> = {
  foundation: "foundation",
  mechanics: "mechanics",
  thermal: "thermal",
  electromagnetism: "electro",
  optics: "electro",
  quantum: "quantum",
};

const sectionByTopic = new Map<string, CatalogSectionId>();
for (const group of topicGroups) {
  const section = SECTION_BY_GROUP[group.id];
  if (!section) continue;
  for (const slug of group.topicSlugs) sectionByTopic.set(slug, section);
}
sectionByTopic.set("physics-basics", "language");

const NODE_SECTION: Record<string, CatalogSectionId> = {
  math: "foundation",
  si: "foundation",
  basics: "language",
  motion: "mechanics",
  forces: "mechanics",
  friction: "mechanics",
  "thermal-processes": "thermal",
  phase: "thermal",
  "electric-circuit": "electro",
  optics: "electro",
};

export function sectionIdForTopic(slug: string): CatalogSectionId {
  return sectionByTopic.get(slug) ?? "foundation";
}

export function sectionIdForNode(node: string): CatalogSectionId {
  return NODE_SECTION[node] ?? "foundation";
}

export function sectionIdForTopics(topicIds: string[]): CatalogSectionId {
  return topicIds[0] ? sectionIdForTopic(topicIds[0]) : "foundation";
}

export function sectionTitle(id: CatalogSectionId): string {
  return catalogSectionById.get(id)?.title ?? id;
}

export function topicTitle(slug: string): string {
  return topicBySlug.get(slug)?.title ?? slug;
}

export function visualNeedLabel(kind?: VisualNeed): string {
  if (kind === "graph") return "Нужен график";
  if (kind === "illustration") return "Нужна иллюстрация";
  return "";
}

const SECTION_BY_TITLE = new Map(catalogSections.map((section) => [section.title, section.id]));

export function sectionIdFromTitle(title: string): CatalogSectionId {
  return SECTION_BY_TITLE.get(title) ?? "foundation";
}
