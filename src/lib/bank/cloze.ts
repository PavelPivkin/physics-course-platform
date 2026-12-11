import type { ClozeBlank, ClozePart, ClozeTerm } from "../../types/assessment.ts";

const BLANK_RE = /\[\[([a-z0-9][a-z0-9_-]{0,31})\]\]/gi;

export function clozePartsToText(parts: ClozePart[]): string {
  return parts.map((part) => (typeof part === "string" ? part : `[[${part.blank}]]`)).join("");
}

export function clozeTextToParts(text: string): ClozePart[] {
  const parts: ClozePart[] = [];
  let last = 0;
  const source = text ?? "";
  for (const match of source.matchAll(BLANK_RE)) {
    const index = match.index ?? 0;
    if (index > last) parts.push(source.slice(last, index));
    parts.push({ blank: match[1] });
    last = index + match[0].length;
  }
  if (last < source.length) parts.push(source.slice(last));
  return parts.filter((part) => typeof part !== "string" || part.length > 0);
}

export function blankIdsFromParts(parts: ClozePart[]): string[] {
  return parts.flatMap((part) => (typeof part === "string" ? [] : [part.blank]));
}

export function nextBlankId(existing: Iterable<string>): string {
  const taken = new Set(existing);
  let index = 1;
  while (taken.has(`b${index}`)) index += 1;
  return `b${index}`;
}

export function insertBlankMarker(text: string, start: number, end: number, blankId: string): string {
  const from = Math.max(0, Math.min(start, end, text.length));
  const to = Math.max(0, Math.max(start, end, from));
  return `${text.slice(0, from)}[[${blankId}]]${text.slice(to)}`;
}

export function slugTermId(label: string, taken: Set<string>): string {
  const base = [...label.toLowerCase()].map((char) => (/[a-z0-9]/.test(char) ? char : "-")).join("").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "term";
  let id = base;
  let n = 2;
  while (taken.has(id)) {
    id = `${base}-${n}`;
    n += 1;
  }
  return id;
}

export function ensureBlanksForParts(parts: ClozePart[], blanks: ClozeBlank[], terms: ClozeTerm[]): ClozeBlank[] {
  const termIds = new Set(terms.map((term) => term.id));
  const byId = new Map(blanks.map((blank) => [blank.id, blank]));
  return blankIdsFromParts(parts).map((id) => {
    const prev = byId.get(id);
    const correct = prev && termIds.has(prev.correct) ? prev.correct : (terms[0]?.id ?? "");
    const choices = (prev?.choices ?? []).filter((choice) => termIds.has(choice));
    return { id, correct, choices: choices.length ? choices : undefined };
  });
}
