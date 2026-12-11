import { catalogSections, type CatalogSectionId } from "../../data/catalogTaxonomy.ts";
import { BANK_KINDS, type BankKind } from "./types.ts";

export function formatTimeLimit(sec?: number | null): string {
  if (!sec) return "";
  if (sec % 60 === 0) return `${sec / 60} мин`;
  if (sec > 60) return `${Math.floor(sec / 60)} мин ${sec % 60} с`;
  return `${sec} с`;
}

export const BANK_KIND_TITLES: Record<BankKind, string> = {
  single: "Один вариант",
  multi: "Несколько вариантов",
  number: "Числовой ответ",
  cloze: "Вставка слов",
  match: "Соответствие",
  custom: "Особая механика",
  board: "Развёрнутый ответ",
};

export function bankKindTitle(kind: BankKind): string {
  return BANK_KIND_TITLES[kind] ?? kind;
}

export function bankSectionTitle(id: string): string {
  return catalogSections.find((section) => section.id === id)?.title ?? id;
}

export const FILTER_KIND_GROUPS: Array<{ id: BankKind | "choice"; title: string; kinds: BankKind[] }> = [
  { id: "choice", title: "Тест", kinds: ["single", "multi"] },
  { id: "number", title: "Числовой ответ", kinds: ["number"] },
  { id: "cloze", title: "Вставка слов", kinds: ["cloze"] },
  { id: "match", title: "Соответствие", kinds: ["match"] },
  { id: "board", title: "Развёрнутый ответ", kinds: ["board"] },
];

export function isBankKind(value: unknown): value is BankKind {
  return typeof value === "string" && (BANK_KINDS as readonly string[]).includes(value);
}

export const CATALOG_SECTION_IDS: CatalogSectionId[] = catalogSections.map((section) => section.id);
