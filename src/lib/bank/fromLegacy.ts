import { boardTaskRegistry } from "../../data/boardTasks.ts";
import { questionBank } from "../../data/questionBank.ts";
import { boardTaskToBankItem, questionToBankItem } from "./convert.ts";
import type { BankItem } from "./types.ts";

/** Снимок банка из текущих TS-файлов. Используется seed и fallback без API. */
export function legacyBankItems(): BankItem[] {
  const questions = questionBank.map(questionToBankItem);
  const boards = boardTaskRegistry.map(boardTaskToBankItem);
  const seen = new Set<string>();
  const items: BankItem[] = [];
  for (const item of [...questions, ...boards]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  return items;
}
