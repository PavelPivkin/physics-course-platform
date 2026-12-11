import type { CatalogSectionId, VisualNeed } from "../../data/catalogTaxonomy.ts";
import type {
  ClozeBlank,
  ClozePart,
  ClozeTerm,
  MatchOption,
  QuestionLevel,
  QuestionVariant,
  QuestionVisual,
  TheoryRef,
} from "../../types/assessment.ts";
import type { BoardDocument } from "../../scripts/physics/scene-storage.ts";

export const BANK_KINDS = ["single", "multi", "number", "cloze", "match", "custom", "board"] as const;
export type BankKind = (typeof BANK_KINDS)[number];

export const BANK_STATUSES = ["draft", "published", "archived"] as const;
export type BankStatus = (typeof BANK_STATUSES)[number];

export const BANK_SOURCE_TYPES = ["fipi", "author", "analog"] as const;
export type BankSourceType = (typeof BANK_SOURCE_TYPES)[number];

export const BANK_SCENE_KINDS = ["friction-spring", "momentum-skater-recoil", "statement"] as const;
export type BankSceneKind = (typeof BANK_SCENE_KINDS)[number];

export interface BankSource {
  type: BankSourceType;
  title: string;
  href?: string;
  year?: number;
  documentStatus?: string;
}

export type SinglePayload = {
  options: string[];
  answer: number;
  formula?: string;
  visual?: QuestionVisual;
  hint?: string;
};
export type MultiPayload = {
  options: string[];
  answers: number[];
  formula?: string;
  visual?: QuestionVisual;
  hint?: string;
};
export type NumberPayload = {
  value: number;
  unit?: string;
  absTolerance?: number;
  relTolerance?: number;
  format?: string;
  formula?: string;
  hint?: string;
};
export type ClozePayload = {
  parts: ClozePart[];
  terms: ClozeTerm[];
  blanks: ClozeBlank[];
  hint?: string;
};
export type MatchPayload = {
  left: MatchOption[];
  right: MatchOption[];
  answers: Record<string, string>;
  hint?: string;
};
export type CustomPayload = {
  mechanicId: string;
  config?: Record<string, unknown>;
};
export type BoardPayload = {
  answer: string;
  solution: string[];
};

export type BankPayload =
  | SinglePayload
  | MultiPayload
  | NumberPayload
  | ClozePayload
  | MatchPayload
  | CustomPayload
  | BoardPayload;

export interface BankItem {
  id: string;
  kind: BankKind;
  revision: number;
  status: BankStatus;
  title: string;
  statement: string;
  explanation: string;
  node: string;
  sectionId: CatalogSectionId;
  topicIds: string[];
  skillIds: string[];
  tags: string[];
  level?: QuestionLevel;
  ogeTask?: number;
  timeLimitSec?: number;
  needsVisual?: VisualNeed;
  source: BankSource;
  theoryRef?: TheoryRef;
  typicalErrors: string[];
  inVariablePools: boolean;
  payload: BankPayload;
  variants?: QuestionVariant[];
  sceneKind?: BankSceneKind | null;
  createdBy?: string | null;
  updatedBy?: string | null;
  createdAt?: string;
  updatedAt?: string;
  archivedAt?: string | null;
}

/** Карточка списка: без ответов, пояснения и сцены. */
export interface BankItemCard {
  id: string;
  kind: BankKind;
  revision: number;
  status: BankStatus;
  title: string;
  statement: string;
  sectionId: CatalogSectionId;
  topicIds: string[];
  skillIds: string[];
  tags: string[];
  level?: QuestionLevel;
  ogeTask?: number;
  timeLimitSec?: number;
  needsVisual?: VisualNeed;
  sourceTitle: string;
  sceneKind?: BankSceneKind | null;
  hasScene: boolean;
  node: string;
}

export interface BankQuery {
  q?: string;
  kind?: BankKind | "";
  section?: string;
  topicIds?: string[];
  skill?: string;
  level?: QuestionLevel | "";
  oge?: number | "";
  hasScene?: boolean | "";
  status?: BankStatus | "";
  /** `recent` — недавно изменённые (для автора); по умолчанию порядок каталога. */
  sort?: "recent" | "";
  cursor?: string;
  limit?: number;
}

export interface BankListPage {
  items: BankItemCard[];
  nextCursor: string | null;
  total: number;
}

export interface BankFacets {
  kinds: Record<string, number>;
  sections: Record<string, number>;
  levels: Record<string, number>;
  oge: Record<string, number>;
  statuses?: Record<string, number>;
}

export interface BankSnapshot {
  version: string;
  generatedAt: string;
  items: BankItem[];
  scenes: Record<string, BoardDocument>;
}

export interface BankRevisionSummary {
  revision: number;
  comment?: string;
  createdBy?: string | null;
  createdAt: string;
}

export interface BankItemAnalytics {
  attempts: number;
  uniqueStudents: number;
  firstTryCorrectRatio: number | null;
  correctRatio: number | null;
  skipRatio: number | null;
  timeoutRatio: number | null;
  medianDurationSec: number | null;
  p75DurationSec: number | null;
  p90DurationSec: number | null;
  hintsUsedAvg: number | null;
  distractors: Array<{ id: string; count: number }>;
  boardsOpened?: number;
  homework: { open: number; submitted: number; confirmed: number; returned: number };
}

export const DEFAULT_BANK_SOURCE: BankSource = { type: "author", title: "" };

export const BANK_ITEM_ID_RE = /^[a-z0-9][a-z0-9._-]{0,79}$/;
export const LIST_PAGE_SIZE = 40;
export const BATCH_LIMIT = 200;
