import assert from "node:assert/strict";
import test from "node:test";
import { PREVIEW_ROLE_STORAGE_KEY } from "../dev/previewRole.ts";
import { STORAGE_KEY } from "./store.ts";
import {
  audienceFromRole,
  readStoredAudience,
  resolveProfileAudience,
  tabsForAudience,
} from "./profileNav.ts";

class Memory {
  readonly data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}

test("преподаватель видит профиль, группы и учеников, ученик — друзей и игры", () => {
  assert.deepEqual(tabsForAudience("teacher").map((tab) => tab.id), ["profile", "groups", "students"]);
  assert.deepEqual(tabsForAudience("teacher").map((tab) => tab.label), ["Профиль", "Группы", "Ученики"]);
  assert.deepEqual(tabsForAudience("student").map((tab) => tab.id), ["profile", "friends", "battle", "league"]);
  assert.deepEqual(tabsForAudience("student", true).map((tab) => tab.id), ["profile", "friends", "duels", "battle", "league"]);
});

test("роль admin считается преподавательской", () => {
  assert.equal(audienceFromRole("admin"), "teacher");
  assert.equal(audienceFromRole("teacher"), "teacher");
  assert.equal(audienceFromRole("student"), "student");
  assert.equal(audienceFromRole(undefined), "student");
});

test("creator видит те же вкладки, что преподаватель", () => {
  assert.equal(audienceFromRole("creator"), "teacher");
  assert.deepEqual(tabsForAudience(audienceFromRole("creator")).map((tab) => tab.id), ["profile", "groups", "students"]);
});

test("предпросмотр роли важнее сервера и локального профиля", () => {
  assert.equal(resolveProfileAudience({ preview: "teacher", meRole: "student", playerRole: "student" }), "teacher");
  assert.equal(resolveProfileAudience({ preview: "student", meRole: "teacher" }), "student");
  assert.equal(resolveProfileAudience({ meRole: "teacher", playerRole: "student" }), "teacher");
  assert.equal(resolveProfileAudience({ playerRole: "teacher" }), "teacher");
});

test("из хранилища сначала читается предпросмотр, затем роль игрока", () => {
  const storage = new Memory();
  assert.equal(readStoredAudience(storage), "student");
  storage.setItem(STORAGE_KEY, JSON.stringify({ profile: { role: "teacher" } }));
  assert.equal(readStoredAudience(storage), "teacher");
  storage.setItem(PREVIEW_ROLE_STORAGE_KEY, "student");
  assert.equal(readStoredAudience(storage), "student");
});
