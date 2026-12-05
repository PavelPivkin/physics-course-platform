import type { AnswerEventDetail, RewardEvent, RoundCompleteEventDetail } from "../../types/gamification.ts";
import { mountPreviewRoleBanner, syncPreviewRoleFromUrl } from "../dev/previewRole.ts";
import { getAccount } from "./account.ts";
import { getStore } from "./client.ts";
import { createCurrencyIconElement, type CurrencyKind } from "./currency.ts";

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

interface ToastLine {
  kind: string;
  text: string;
  /** Если задано, вместо слов рисуется иконка валюты: «+5 [иконка] · причина». */
  currency?: CurrencyKind;
  amount?: number;
  reason?: string;
}

function summarize(events: RewardEvent[]): ToastLine[] {
  const impulse = events.filter((event) => event.kind === "impulse").reduce((sum, event) => sum + (event.amount ?? 0), 0);
  const lines: ToastLine[] = [];
  if (impulse > 0) lines.push({ kind: "impulse", currency: "impulse", amount: impulse, text: `+${impulse} импульса` });
  for (const event of events) {
    if (event.kind === "impulse") continue;
    lines.push({ kind: event.kind, text: event.text, currency: event.currency, amount: event.amount, reason: event.reason });
  }
  return lines.slice(0, MAX_LINES);
}

function fillToast(toast: HTMLElement, line: ToastLine) {
  if (!line.currency || !line.amount) {
    toast.textContent = line.text;
    return;
  }
  // Полный текст для скринридера; видимая часть — число и иконка.
  toast.setAttribute("aria-label", line.text);
  const amount = document.createElement("b");
  amount.textContent = `+${line.amount}`;
  toast.append(amount, createCurrencyIconElement(line.currency));
  if (line.reason) {
    const reason = document.createElement("span");
    reason.className = "toast-reason";
    reason.textContent = line.reason;
    toast.append(reason);
  }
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
    fillToast(toast, line);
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
  // ВРЕМЕННО: плашка предпросмотра роли. Удалить вместе с src/lib/dev/previewRole.ts перед продом.
  syncPreviewRoleFromUrl();
  mountPreviewRoleBanner();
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
      meta: {
        revision: detail.revision,
        instanceId: detail.instanceId,
        seed: detail.seed,
        sessionId: detail.sessionId,
        context: detail.context,
        response: detail.response,
        score: detail.score,
        maxScore: detail.maxScore,
        hintsUsed: detail.hintsUsed,
        timedOut: detail.timedOut,
        skipped: detail.skipped,
        durationMs: detail.durationMs,
        timeLimitSec: detail.timeLimitSec,
        attemptNo: detail.attemptNo,
      },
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
