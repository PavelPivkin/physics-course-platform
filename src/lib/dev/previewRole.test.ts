import assert from "node:assert/strict";
import test from "node:test";
import type { Group, Me } from "../../types/social.ts";
import {
  applyPreviewGroup,
  applyPreviewMe,
  modeFromSearch,
  PREVIEW_ROLE_STORAGE_KEY,
  readPreviewRole,
  storePreviewRole,
  type PreviewRoleStorage,
} from "./previewRole.ts";

class Memory implements PreviewRoleStorage {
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

test("mode=student и mode=teacher пишутся в хранилище, mode=off стирает", () => {
  const storage = new Memory();
  assert.equal(storePreviewRole("student", storage), "student");
  assert.equal(storage.getItem(PREVIEW_ROLE_STORAGE_KEY), "student");
  assert.equal(readPreviewRole(storage), "student");
  assert.equal(storePreviewRole("teacher", storage), "teacher");
  assert.equal(storePreviewRole("off", storage), null);
  assert.equal(readPreviewRole(storage), null);
});

test("постороннее значение mode не затирает уже выбранную роль", () => {
  const storage = new Memory();
  storePreviewRole("teacher", storage);
  assert.equal(storePreviewRole("guest", storage), "teacher");
  assert.equal(storePreviewRole(null, storage), "teacher");
});

test("из адреса читаются только teacher, student и off", () => {
  assert.equal(modeFromSearch("?mode=student"), "student");
  assert.equal(modeFromSearch("mode=teacher&g=1"), "teacher");
  assert.equal(modeFromSearch("?paywall=1&mode=off"), "off");
  assert.equal(modeFromSearch("?mode=admin"), null);
  assert.equal(modeFromSearch(""), null);
});

test("подмена роли не меняет исходный объект", () => {
  const me = { role: "admin" } as Me;
  const student = applyPreviewMe(me, "student");
  assert.equal(student.role, "student");
  assert.equal(me.role, "admin");
  assert.equal(applyPreviewMe(student, "student"), student);

  const group = { role: "teacher", title: "ОГЭ" } as Group;
  const asStudent = applyPreviewGroup(group, "student");
  assert.equal(asStudent.role, "student");
  assert.equal(asStudent.title, "ОГЭ");
  assert.equal(group.role, "teacher");
  assert.equal(applyPreviewGroup(group, null), group);
});
