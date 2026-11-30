import type { AnswerEventDetail, RewardEvent, RoundCompleteEventDetail } from "../../types/gamification.ts";
import { getAccount } from "./account.ts";
import { getStore } from "./client.ts";

/**
 * Мост между тренажёрами и игровым стором. Тренажёры (в том числе inline-скрипты без модулей)
 * отправляют события в `window`, а мост начисляет награды и показывает всплывающие подсказки.
 *
 *   window.dispatchEvent(new CustomEvent("physics:answer", { detail: { source, questionId, skill, correct } }))
 *   window.dispatchEvent(new CustomEvent("physics:round-complete", { detail: { source, correct, total, nodeId? } }))
 */

const FLUSH_DELAY_MS = 350;
const TOAST_LIFETIME_MS = 3200;
const MAX_LINES = 4;

let pending: RewardEvent[] = [];
let flushTimer: number | undefined;
let container: HTMLElement | null = null;

function ensureContainer(): HTMLElement {
  if (container && document.body.contains(container)) return container;
  container = document.createElement("div");
  container.className = "reward-toasts";
  container.setAttribute("role", "status");
  container.setAttribute("aria-live", "polite");
  document.body.append(container);
  return container;
}

function summarize(events: RewardEvent[]): Array<{ text: string; kind: string }> {
  const impulse = events.filter((event) => event.kind === "impulse").reduce((sum, event) => sum + (event.amount ?? 0), 0);
  const lines: Array<{ text: string; kind: string }> = [];
  if (impulse > 0) lines.push({ text: `+${impulse} импульса`, kind: "impulse" });
  for (const event of events) {
    if (event.kind !== "impulse") lines.push({ text: event.text, kind: event.kind });
  }
  return lines.slice(0, MAX_LINES);
}

function flush() {
  flushTimer = undefined;
  const lines = summarize(pending);
  pending = [];
  if (!lines.length) return;
  const root = ensureContainer();
  for (const line of lines) {
    const toast = document.createElement("div");
    toast.className = `reward-toast reward-${line.kind}`;
    toast.textContent = line.text;
    root.append(toast);
    window.setTimeout(() => toast.remove(), TOAST_LIFETIME_MS);
  }
}

function queueToast(events: RewardEvent[]) {
  if (!events.length) return;
  pending.push(...events);
  if (flushTimer === undefined) flushTimer = window.setTimeout(flush, FLUSH_DELAY_MS);
}

function start() {
  const store = getStore();
  store.subscribeRewards(queueToast);
  // Восстанавливаем вход (если он был) на любой странице, чтобы прогресс синхронизировался с сервером.
  void getAccount().init();

  window.addEventListener("physics:answer", (event) => {
    const detail = (event as CustomEvent<AnswerEventDetail>).detail;
    if (!detail || typeof detail.questionId !== "string") return;
    detail.result = store.recordAnswer({
      source: String(detail.source ?? "trainer"),
      questionId: detail.questionId,
      skill: String(detail.skill ?? "Без навыка"),
      correct: Boolean(detail.correct),
    });
  });

  window.addEventListener("physics:round-complete", (event) => {
    const detail = (event as CustomEvent<RoundCompleteEventDetail>).detail;
    if (!detail) return;
    const result = store.completeRound({
      source: String(detail.source ?? "trainer"),
      correct: Number(detail.correct) || 0,
      total: Number(detail.total) || 0,
      nodeId: detail.nodeId,
      attemptId: `${detail.source}:${Date.now()}`,
    });
    detail.result = result.events;
    detail.passed = result.passed;
    detail.nodeCompleted = result.nodeCompleted;
  });
}

if (typeof window !== "undefined") start();
