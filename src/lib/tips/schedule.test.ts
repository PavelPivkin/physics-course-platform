import assert from "node:assert/strict";
import test from "node:test";
import type { MicroTip } from "../../data/microTips.ts";
import { DAY_MS, pickTip, recordShown, type TipHistory } from "./schedule.ts";

const tip = (tipId: string, nodeIds: string[]): MicroTip => ({ tipId, text: tipId, nodeIds, topicIds: [], skillIds: [] });
const tips = [tip("a", ["x"]), tip("b", ["y"]), tip("c", ["y"])];
const first = () => 0;

test("новая карточка выбирается по теме сессии", () => {
  assert.equal(pickTip(tips, {}, 0, "x", first)?.tipId, "a");
  assert.equal(pickTip(tips, {}, 0, "y", first)?.tipId, "b");
});

test("recordShown: первый показ откладывает повтор на день, затем на 3, 7, 14, 30", () => {
  let history: TipHistory = recordShown({}, "a", 1000);
  assert.equal(history.a.nextDueAt, 1000 + DAY_MS);
  assert.equal(history.a.step, 0);
  const days = [3, 7, 14, 30, 30];
  let now = 1000;
  for (const gap of days) {
    now += DAY_MS * 40;
    history = recordShown(history, "a", now);
    assert.equal(history.a.nextDueAt, now + gap * DAY_MS);
  }
  assert.equal(history.a.shown, 6);
  assert.equal(history.a.firstShownAt, 1000);
});

test("наступившее повторение приоритетнее новой карточки", () => {
  const history = recordShown({}, "c", 0);
  assert.equal(pickTip(tips, history, DAY_MS + 1, "x", first)?.tipId, "c");
  // До срока выбираем новую.
  assert.notEqual(pickTip(tips, history, DAY_MS - 1, "y", first)?.tipId, "c");
});

test("если все карточки уже показаны и сроков нет, берётся показанная раньше всех", () => {
  let history: TipHistory = {};
  history = recordShown(history, "a", 100);
  history = recordShown(history, "b", 200);
  history = recordShown(history, "c", 300);
  assert.equal(pickTip(tips, history, 400, undefined, first)?.tipId, "a");
});

test("пустой банк не ломает выбор", () => {
  assert.equal(pickTip([], {}, 0), null);
});
