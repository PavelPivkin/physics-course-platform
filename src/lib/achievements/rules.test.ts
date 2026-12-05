import assert from "node:assert/strict";
import test from "node:test";
import { achievementById, achievements } from "../../data/achievements.ts";
import { avatarItemById } from "../../data/avatarCatalog.ts";
import { earnedAfterBattle } from "./rules.ts";

const base = { won: true, reason: "score" as const, totalWins: 1, roundCorrect: [2, 1, 2] };

test("первая победа даёт «Первую искру», повторно не выдаётся", () => {
  assert.deepEqual(earnedAfterBattle(base), ["battle-wins-1"]);
  assert.deepEqual(earnedAfterBattle({ ...base, totalWins: 2 }, ["battle-wins-1"]), []);
});

test("ступени лестницы: 10, 25, 50, 100, 200 побед", () => {
  for (const wins of [10, 25, 50, 100, 200]) {
    const earned = earnedAfterBattle({ ...base, totalWins: wins }, ["battle-wins-1"]);
    assert.ok(earned.includes(`battle-wins-${wins}`), `${wins} побед`);
  }
  assert.deepEqual(earnedAfterBattle({ ...base, totalWins: 9 }, ["battle-wins-1"]), []);
});

test("если несколько порогов пропущены, выдаются все достигнутые", () => {
  const earned = earnedAfterBattle({ ...base, totalWins: 25 });
  assert.deepEqual(earned, ["battle-wins-1", "battle-wins-10", "battle-wins-25"]);
});

test("поражение и ничья побед не дают, безупречный раунд — дают", () => {
  assert.deepEqual(earnedAfterBattle({ ...base, won: false, totalWins: 5 }), []);
  assert.deepEqual(earnedAfterBattle({ ...base, won: false, roundCorrect: [3, 0, 1] }), ["battle-perfect-round"]);
});

test("досрочная победа и победа в дополнительном раунде", () => {
  assert.ok(earnedAfterBattle({ ...base, totalWins: 3, reason: "early" }, ["battle-wins-1"]).includes("battle-early-win"));
  assert.ok(earnedAfterBattle({ ...base, totalWins: 3, reason: "extra" }, ["battle-wins-1"]).includes("battle-extra-win"));
  assert.ok(!earnedAfterBattle({ ...base, won: false, reason: "early" }).includes("battle-early-win"));
});

test("техническая победа достижений не даёт", () => {
  assert.deepEqual(earnedAfterBattle({ ...base, reason: "forfeit", roundCorrect: [3] }), []);
});

test("все предметы-награды существуют и выдаются именно за это достижение", () => {
  for (const item of achievements) {
    for (const itemId of item.rewardItemIds) {
      const avatarItem = avatarItemById.get(itemId);
      assert.ok(avatarItem, `предмета ${itemId} нет в каталоге`);
      assert.deepEqual(avatarItem.acquisition, { kind: "achievement", id: item.id }, itemId);
    }
  }
  assert.equal(achievementById.size, achievements.length);
});
