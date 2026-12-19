import assert from "node:assert/strict";
import test from "node:test";
import {
  canEditLearningContent,
  isCreatorRole,
  isTeachingRole,
  isUserRole,
  matchesCreatorMessenger,
  parseCreatorIds,
  USER_ROLES,
} from "./roles.ts";

test("известный набор ролей аккаунта", () => {
  assert.deepEqual([...USER_ROLES], ["student", "teacher", "admin", "creator", "ai-creator"]);
  assert.equal(isUserRole("creator"), true);
  assert.equal(isUserRole("ai-creator"), true);
  assert.equal(isUserRole("teacher"), true);
  assert.equal(isUserRole("boss"), false);
  assert.equal(isUserRole(""), false);
});

test("учитель, admin и creator ведут группы; автор — только creator", () => {
  assert.equal(isTeachingRole("teacher"), true);
  assert.equal(isTeachingRole("admin"), true);
  assert.equal(isTeachingRole("creator"), true);
  assert.equal(isTeachingRole("ai-creator"), false);
  assert.equal(isTeachingRole("student"), false);
  assert.equal(isTeachingRole(undefined), false);
  assert.equal(isCreatorRole("creator"), true);
  assert.equal(isCreatorRole("ai-creator"), false);
  assert.equal(isCreatorRole("teacher"), false);
  assert.equal(isCreatorRole("admin"), false);
  assert.equal(canEditLearningContent("creator"), true);
  assert.equal(canEditLearningContent("ai-creator"), true);
  assert.equal(canEditLearningContent("teacher"), false);
  assert.equal(canEditLearningContent("student"), false);
});

test("списки id автора: обрезка, пустые и повторы", () => {
  assert.deepEqual(parseCreatorIds(undefined), []);
  assert.deepEqual(parseCreatorIds(""), []);
  assert.deepEqual(parseCreatorIds(" 11, 11, 22 , "), ["11", "22"]);
});

test("совпадение id мессенджера с списками автора", () => {
  const lists = { telegram: ["11", "22"], max: ["33"] };
  assert.equal(matchesCreatorMessenger("telegram", "11", lists), true);
  assert.equal(matchesCreatorMessenger("telegram", 22, lists), true);
  assert.equal(matchesCreatorMessenger("max", "33", lists), true);
  assert.equal(matchesCreatorMessenger("telegram", "33", lists), false);
  assert.equal(matchesCreatorMessenger("max", "11", lists), false);
  assert.equal(matchesCreatorMessenger("telegram", "99", lists), false);
});
