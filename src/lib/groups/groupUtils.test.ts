import assert from "node:assert/strict";
import test from "node:test";
import { lastActiveLabel, memberSummary, memberTitle, parseInviteToken } from "./groupUtils.ts";

const TOKEN = "abcDEF0123456789_-xyzXYZ0";

test("parseInviteToken принимает ссылку, голый токен и отвергает мусор", () => {
  assert.equal(parseInviteToken(`https://yasamreshu.online/join/?c=${TOKEN}`), TOKEN);
  assert.equal(parseInviteToken(`  ${TOKEN}  `), TOKEN);
  assert.equal(parseInviteToken("https://yasamreshu.online/join/"), "");
  assert.equal(parseInviteToken("короткий"), "");
  assert.equal(parseInviteToken(""), "");
});

test("lastActiveLabel описывает давность по календарным дням", () => {
  const now = new Date(2026, 11, 3, 12, 0);
  assert.equal(lastActiveLabel(null, now), "ещё не заходил(а)");
  assert.equal(lastActiveLabel(new Date(2026, 11, 3, 1, 0).toISOString(), now), "сегодня");
  assert.equal(lastActiveLabel(new Date(2026, 11, 2, 23, 0).toISOString(), now), "вчера");
  assert.equal(lastActiveLabel(new Date(2026, 11, 1, 9, 0).toISOString(), now), "2 дня назад");
  assert.equal(lastActiveLabel(new Date(2026, 10, 12, 9, 0).toISOString(), now), "21 день назад");
  assert.equal(lastActiveLabel(new Date(2026, 5, 1, 9, 0).toISOString(), now), "давно не заходил(а)");
});

test("memberSummary не показывает устаревшую серию и прошлую неделю", () => {
  const now = new Date(2026, 11, 3, 12, 0);
  const progress = (patch: object) => ({ progress: { currentStreak: 5, longestStreak: 9, lastCompletedOn: "2026-12-03", streakFreezes: 0, weeklyImpulse: 40, weekKey: "2026-W49", totalImpulse: 300, ...patch } });
  assert.deepEqual(memberSummary(progress({}), now), { streak: 5, streakState: "safe", weeklyImpulse: 40, doneToday: true });
  assert.deepEqual(memberSummary(progress({ lastCompletedOn: "2026-12-02" }), now), { streak: 5, streakState: "at_risk", weeklyImpulse: 40, doneToday: false });
  assert.deepEqual(memberSummary(progress({ lastCompletedOn: "2026-11-20", weekKey: "2026-W47" }), now), { streak: 0, streakState: "none", weeklyImpulse: 0, doneToday: false });
  assert.deepEqual(memberSummary({}, now), { streak: 0, streakState: "none", weeklyImpulse: 0, doneToday: false });
});

test("memberTitle ставит подпись преподавателя выше имени профиля", () => {
  assert.deepEqual(memberTitle({ label: "Маша К.", displayName: "Маша!" }), { title: "Маша К.", subtitle: "В профиле: Маша!" });
  assert.deepEqual(memberTitle({ label: null, displayName: "Ваня" }), { title: "Ваня", subtitle: null });
});
