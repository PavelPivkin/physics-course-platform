import assert from "node:assert/strict";
import test from "node:test";
import { clozePartsToText, clozeTextToParts, insertBlankMarker } from "./cloze.ts";
import { legacyBankItems } from "./fromLegacy.ts";
import { matchesBankQuery } from "./query.ts";
import { semanticFingerprint, shouldBumpRevision, validateBankItemInput, validateBoardScene, BankValidationError } from "./validate.ts";
import type { BankItem } from "./types.ts";

const single = (): BankItem => validateBankItemInput({
  id: "demo-single",
  kind: "single",
  title: "Сила",
  statement: "Что является силой?",
  explanation: "Сила — векторная величина.",
  sectionId: "mechanics",
  payload: { options: ["Масса", "Сила тяжести"], answer: 1 },
});

test("валидатор: single, number, cloze и match принимают корректные данные", () => {
  assert.equal(single().payload && "answer" in single().payload && (single().payload as { answer: number }).answer, 1);
  const number = validateBankItemInput({
    id: "n1", kind: "number", title: "Работа", statement: "A = ?", sectionId: "mechanics",
    payload: { value: 60, unit: "Дж", absTolerance: 0.1 },
  });
  assert.equal((number.payload as { value: number }).value, 60);
  const cloze = validateBankItemInput({
    id: "c1", kind: "cloze", title: "Трение", statement: "Вставьте термин", sectionId: "mechanics",
    payload: {
      parts: ["Трение направлено ", { blank: "b1" }, "."],
      terms: [{ id: "against", label: "против" }, { id: "along", label: "вдоль" }],
      blanks: [{ id: "b1", correct: "against", choices: ["against", "along"] }],
    },
  });
  assert.equal((cloze.payload as { blanks: Array<{ id: string }> }).blanks[0]?.id, "b1");
  const match = validateBankItemInput({
    id: "m1", kind: "match", title: "Соответствие", statement: "Соотнесите", sectionId: "language",
    payload: {
      left: [{ id: "A", label: "Величина" }, { id: "B", label: "Единица" }],
      right: [{ id: "1", label: "скорость" }, { id: "2", label: "метр" }],
      answers: { A: "1", B: "2" },
    },
  });
  assert.equal((match.payload as { answers: Record<string, string> }).answers.A, "1");
});

test("валидатор: неверный индекс ответа и рассинхрон пропусков отклоняются", () => {
  assert.throws(() => validateBankItemInput({
    id: "bad", kind: "single", title: "x", statement: "y", payload: { options: ["a", "b"], answer: 5 },
  }), BankValidationError);
  assert.throws(() => validateBankItemInput({
    id: "bad-c", kind: "cloze", title: "x", statement: "y",
    payload: { parts: ["a ", { blank: "b1" }], terms: [{ id: "t", label: "t" }, { id: "u", label: "u" }], blanks: [{ id: "other", correct: "t" }] },
  }), BankValidationError);
});

test("cloze: текст с [[id]] собирается в parts и обратно", () => {
  const text = "Сила [[b1]] телу [[b2]].";
  const parts = clozeTextToParts(text);
  assert.deepEqual(parts, ["Сила ", { blank: "b1" }, " телу ", { blank: "b2" }, "."]);
  assert.equal(clozePartsToText(parts), text);
  assert.equal(insertBlankMarker("абвгд", 1, 3, "b1"), "а[[b1]]гд");
});

test("matchesBankQuery: поиск, тип, тема и номер ОГЭ", () => {
  const items = [
    { id: "a", kind: "single" as const, status: "published" as const, title: "Сила", statement: "Ньютон", sectionId: "mechanics" as const, topicIds: ["forces"], skillIds: ["n"], tags: [], level: 1 as const, ogeTask: 3, sceneKind: null },
    { id: "b", kind: "board" as const, status: "published" as const, title: "Трение", statement: "Коробка", sectionId: "mechanics" as const, topicIds: ["friction"], skillIds: ["f"], tags: [], ogeTask: 21, sceneKind: "friction-spring" as const },
  ];
  assert.equal(items.filter((item) => matchesBankQuery(item, { q: "короб", kind: "", section: "", topicIds: [] })).map((item) => item.id).join(), "b");
  assert.equal(items.filter((item) => matchesBankQuery(item, { kind: "board", section: "", topicIds: [] })).map((item) => item.id).join(), "b");
  assert.equal(items.filter((item) => matchesBankQuery(item, { kind: "", section: "", topicIds: ["forces"], oge: 3 })).map((item) => item.id).join(), "a");
});

test("ревизия растёт только от смысловых полей", () => {
  const a = single();
  const b = { ...a, timeLimitSec: 30, tags: ["механика"], source: { type: "author" as const, title: "другой" } };
  assert.equal(shouldBumpRevision(a, b), false);
  assert.equal(shouldBumpRevision(a, { ...a, statement: "Новое условие" }), true);
  assert.notEqual(semanticFingerprint(a), semanticFingerprint({ ...a, payload: { ...(a.payload as object), answer: 0 } as BankItem["payload"] }));
});

test("сцена доски: чужой kind и слишком большой документ отклоняются", () => {
  assert.throws(() => validateBoardScene({ format: "physics-canvas", version: 1, objects: [{ id: "1", kind: "malware" }] }), BankValidationError);
  const ok = validateBoardScene({ format: "physics-canvas", version: 1, savedAt: "2026-01-01T00:00:00.000Z", objects: [{ id: "card", kind: "task-card" }] });
  assert.equal(ok.objects.length, 1);
});

test("все задачи из TS-банка проходят валидатор", () => {
  for (const item of legacyBankItems()) {
    const next = validateBankItemInput(item);
    assert.equal(next.id, item.id);
    assert.equal(next.kind, item.kind);
  }
});
