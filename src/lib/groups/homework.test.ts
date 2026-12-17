import assert from "node:assert/strict";
import test from "node:test";
import {
  homeworkAttemptContext,
  homeworkCellLabel,
  homeworkItemSortKey,
  homeworkResumeAction,
  isHomeworkDueTomorrow,
  nextHomeworkResumeIndex,
  parseHomeworkAttemptContext,
  shouldSendHomeworkDue,
  sortHomeworkDraftItems,
  summarizeHomeworkProgress,
} from "./homework.ts";

const window = { from: 18, to: 21 };

test("контекст попытки: homework:{assignmentId}:{itemId}", () => {
  const assignmentId = "11111111-1111-4111-8111-111111111111";
  const itemId = "22222222-2222-4222-8222-222222222222";
  const context = homeworkAttemptContext(assignmentId, itemId);
  assert.equal(context, `homework:${assignmentId}:${itemId}`);
  assert.deepEqual(parseHomeworkAttemptContext(context), { assignmentId, itemId });
  assert.equal(parseHomeworkAttemptContext("test"), null);
  assert.equal(parseHomeworkAttemptContext("homework:short"), null);
});

test("порядок пунктов: тест / несколько / число / вставка / соответствие, затем доска, затем офлайн", () => {
  const items = sortHomeworkDraftItems([
    { sourceKind: "offline", sourceId: "лабораторная" },
    { sourceKind: "board_task", sourceId: "friction-spring" },
    { sourceKind: "question", sourceId: "n-si-1" },
  ]);
  assert.deepEqual(items.map((item) => item.sourceKind), ["question", "board_task", "offline"]);
  assert.ok(homeworkItemSortKey({ sourceKind: "question", questionKind: "single" }) < homeworkItemSortKey({ sourceKind: "question", questionKind: "multi" }));
  assert.ok(homeworkItemSortKey({ sourceKind: "question", questionKind: "multi" }) < homeworkItemSortKey({ sourceKind: "question", questionKind: "number" }));
  assert.ok(homeworkItemSortKey({ sourceKind: "question", questionKind: "number" }) < homeworkItemSortKey({ sourceKind: "question", questionKind: "cloze" }));
  assert.ok(homeworkItemSortKey({ sourceKind: "question", questionKind: "cloze" }) < homeworkItemSortKey({ sourceKind: "question", questionKind: "match" }));
  assert.ok(homeworkItemSortKey({ sourceKind: "question", questionKind: "match" }) < homeworkItemSortKey({ sourceKind: "board_task" }));
  assert.ok(homeworkItemSortKey({ sourceKind: "board_task" }) < homeworkItemSortKey({ sourceKind: "offline" }));
});

test("напоминание накануне: только завтра, в окне 18–21, и только если ещё не сдал", () => {
  const now = new Date("2026-12-04T19:00:00");
  const tomorrow = new Date("2026-12-05T12:00:00");
  const today = new Date("2026-12-04T20:00:00");
  const afterWindow = new Date("2026-12-04T21:00:00");
  assert.equal(isHomeworkDueTomorrow(tomorrow, now), true);
  assert.equal(isHomeworkDueTomorrow(today, now), false);
  assert.equal(shouldSendHomeworkDue({ dueAt: tomorrow, now, window, completed: false, alreadyLogged: false }), true);
  assert.equal(shouldSendHomeworkDue({ dueAt: tomorrow, now: afterWindow, window, completed: false, alreadyLogged: false }), false);
  assert.equal(shouldSendHomeworkDue({ dueAt: tomorrow, now, window, completed: true, alreadyLogged: false }), false, "уже сдал");
  assert.equal(shouldSendHomeworkDue({ dueAt: tomorrow, now, window, completed: false, alreadyLogged: true }), false, "дубль за день");
  assert.equal(shouldSendHomeworkDue({ dueAt: null, now, window, completed: false, alreadyLogged: false }), false);
});

test("сводка домашки: сколько сдали и сколько пунктов ждут проверки", () => {
  const a = "item-a";
  const b = "item-b";
  const summary = summarizeHomeworkProgress(
    [
      { completed: true, items: [{ itemId: a, status: "confirmed" }, { itemId: b, status: "confirmed" }] },
      { completed: false, items: [{ itemId: a, status: "confirmed" }, { itemId: b, status: "submitted" }] },
      { completed: false, items: [{ itemId: a, status: "open" }, { itemId: b, status: "returned" }] },
    ],
    [a, b],
  );
  assert.deepEqual(summary, { studentCount: 3, completedCount: 1, waitingCount: 1, itemConfirmed: [2, 1] });
  assert.equal(homeworkCellLabel("open"), "—");
  assert.equal(homeworkCellLabel("submitted"), "ждёт");
  assert.equal(homeworkCellLabel("confirmed"), "да");
  assert.equal(homeworkCellLabel("returned"), "вернули");
});

test("продолжить с первого открытого или возвращённого пункта", () => {
  assert.equal(nextHomeworkResumeIndex([]), null);
  assert.equal(nextHomeworkResumeIndex([{ status: "confirmed" }, { status: "submitted" }]), null);
  assert.equal(nextHomeworkResumeIndex([{ status: "confirmed" }, { status: "open" }, { status: "returned" }]), 1);
  assert.equal(nextHomeworkResumeIndex([{ status: "submitted" }, { status: "returned" }]), 1);
  assert.equal(nextHomeworkResumeIndex([{}]), 0);
});

test("кнопка у списка: начать, продолжить или скрыть", () => {
  assert.equal(homeworkResumeAction([{ status: "open", required: true }]), "start");
  assert.equal(homeworkResumeAction([{ status: "confirmed", required: true }, { status: "open", required: true }]), "continue");
  assert.equal(homeworkResumeAction([{ status: "returned", required: true }]), "continue");
  assert.equal(homeworkResumeAction([{ status: "confirmed", required: true }, { status: "open", required: false }]), null);
  assert.equal(homeworkResumeAction([{ status: "confirmed", required: true }, { status: "submitted", required: true }]), null);
});
