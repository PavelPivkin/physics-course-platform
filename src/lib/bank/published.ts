import type { BoardTaskDefinition } from "../../data/boardTasks.ts";
import type { QuestionItem, SingleQuestion } from "../../types/assessment.ts";
import { bankItemToBoardTask, bankItemToQuestion } from "./convert.ts";
import { legacyBankItems } from "./fromLegacy.ts";
import type { BankItem } from "./types.ts";

export interface PublishedBank {
  items: BankItem[];
  questions: QuestionItem[];
  questionById: Map<string, QuestionItem>;
  singleQuestions: SingleQuestion[];
  singleById: Map<string, SingleQuestion>;
  boardTasks: BoardTaskDefinition[];
  boardTaskById: Map<string, BoardTaskDefinition>;
}

export function publishedBankFromItems(items: BankItem[]): PublishedBank {
  const published = items.filter((item) => item.status === "published");
  const questions: QuestionItem[] = [];
  const questionById = new Map<string, QuestionItem>();
  const boardTasks: BoardTaskDefinition[] = [];
  const boardTaskById = new Map<string, BoardTaskDefinition>();
  for (const item of published) {
    const question = bankItemToQuestion(item);
    if (question) {
      questions.push(question);
      questionById.set(question.id, question);
    }
    const task = bankItemToBoardTask(item);
    if (task) {
      boardTasks.push(task);
      boardTaskById.set(task.id, task);
    }
  }
  const singleQuestions = questions.filter((question): question is SingleQuestion => question.kind === "single");
  return {
    items: published,
    questions,
    questionById,
    singleQuestions,
    singleById: new Map(singleQuestions.map((question) => [question.id, question])),
    boardTasks,
    boardTaskById,
  };
}

let current = publishedBankFromItems(legacyBankItems());

export let questionBank = current.questions;
export let questionById = current.questionById;
export let singleQuestions = current.singleQuestions;
export let singleById = current.singleById;
export let publishedBoardTasks = current.boardTasks;
export let publishedBoardTaskById = current.boardTaskById;

export function hydratePublishedBank(items: BankItem[]) {
  current = publishedBankFromItems(items);
  questionBank = current.questions;
  questionById = current.questionById;
  singleQuestions = current.singleQuestions;
  singleById = current.singleById;
  publishedBoardTasks = current.boardTasks;
  publishedBoardTaskById = current.boardTaskById;
  return current;
}

export function questionsForNodeIds(nodeIds: string[]): QuestionItem[] {
  const wanted = new Set(nodeIds);
  return questionBank.filter((question) => wanted.has(question.node));
}
