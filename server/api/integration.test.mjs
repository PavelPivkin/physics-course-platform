import "./tz.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { WebSocket } from "ws";
import { questionBank, questionById } from "../../src/data/questionBank.ts";
import { buildApp } from "./app.mjs";
import { sendBotMessage } from "./bots.mjs";
import { loadConfig } from "./config.mjs";
import { createPool, migrate } from "./db.mjs";
import { seedBank } from "./seed-bank.mjs";
import { seedTests } from "./seed-tests.mjs";
import { issueAiToken, revokeAiTokens } from "./ai-token.mjs";
import { expireDuelsAndSessions } from "./scheduler.mjs";
import { refreshBankCache } from "./bank-cache.mjs";
import { sendHomeworkDueReminders } from "./assignments.mjs";
import { normalizeTaskSolutionData } from "../../src/scripts/physics/task-solution-model.ts";

function fillGuidedDocument(document) {
  const next = structuredClone(document);
  const template = next.objects.find((object) => object.kind === "solution-template");
  const data = normalizeTaskSolutionData(template.solution);
  for (const row of data.givenRows) {
    const expected = data.expected.given.find((item) => item.symbol === row.symbol);
    if (!expected) continue;
    row.value = expected.value || "";
    row.unit = expected.unit || "";
    const si = data.siRows.find((item) => item.sourceId === row.id);
    if (si && expected.siValue !== undefined) {
      si.coefficient = String(expected.siValue).replace(".", ",");
      si.unit = expected.siUnit || "";
    }
  }
  data.assembledBlockIds = [...data.expected.solutionBlockIds];
  data.answer = { ...data.expected.answer };
  data.findRows = data.expected.find.map((symbol, index) => ({ id: data.findRows[index]?.id || `find-${index}`, symbol }));
  template.solution = data;
  return next;
}
import { sendStreakReminders, settleLeagues } from "./scheduler.mjs";

/**
 * Интеграционный сценарий на настоящем PostgreSQL.
 * Запуск: TEST_DATABASE_URL=postgres://localhost/physics_test npm run test:server
 * Имя базы обязано заканчиваться на `_test`: схема public пересоздаётся.
 */
const url = process.env.TEST_DATABASE_URL;
const skip = !url ? "нет TEST_DATABASE_URL" : !/_test(\?|$)/.test(url) ? "имя тестовой базы должно оканчиваться на _test" : false;

test("ссылки досок: вход, права, замена, отключение и мягкое удаление", { skip }, async (t) => {
  const { call, login, app, pool } = await createHarness(t);
  const owner = await login("telegram", 9901, "Владелец"), reader = await login("telegram", 9902, "Ученик");
  const readerId = (await call(reader, "GET", "/api/me")).body.id;
  const board = (await call(owner, "POST", "/api/boards", { taskId: "friction-spring" })).body;
  const path = `/api/boards/${board.id}`;
  const link = (await call(owner, "PUT", `${path}/link`, { role: "viewer" })).body;
  assert.ok(link.token);
  assert.equal((await call(reader, "GET", path)).status, 404);
  assert.equal((await app.inject({ method: "POST", url: `${path}/join-link`, payload: { token: link.token } })).statusCode, 401);
  assert.equal((await call(reader, "POST", `${path}/join-link`, { token: "wrong" })).status, 404);
  assert.equal((await call(reader, "POST", `${path}/join-link`, { token: link.token })).status, 200);
  assert.equal((await call(reader, "GET", path)).body.role, "viewer");
  assert.equal((await call(reader, "GET", `${path}/link`)).status, 403);
  assert.equal((await call(reader, "PUT", `${path}/link`, { role: "editor" })).status, 403);
  assert.equal((await call(reader, "PUT", path, { revision: 1, document: board.document })).status, 403);
  assert.equal((await call(reader, "DELETE", path)).status, 403);
  assert.equal(JSON.stringify((await call(reader, "GET", "/api/boards")).body).includes(link.token), false);
  await call(owner, "PUT", `${path}/link`, { role: "editor" });
  assert.equal((await call(reader, "PUT", path, { revision: 1, document: board.document })).status, 200);
  const replacement = (await call(owner, "PUT", `${path}/link`, { role: "viewer", regenerate: true })).body;
  assert.notEqual(replacement.token, link.token);
  assert.equal((await call(reader, "GET", path)).status, 404);
  assert.equal((await call(reader, "POST", `${path}/join-link`, { token: link.token })).status, 404);
  await call(reader, "POST", `${path}/join-link`, { token: replacement.token });
  await call(owner, "PUT", `${path}/access`, { userId: readerId, role: "viewer" });
  await call(owner, "PUT", `${path}/link`, { role: null });
  assert.equal((await call(reader, "GET", path)).body.role, "viewer", "личный доступ сохраняется");
  assert.equal((await call(reader, "POST", `${path}/join-link`, { token: replacement.token })).status, 404);
  assert.ok((await call(owner, "GET", "/api/boards/contacts")).body.contacts.some((contact) => contact.userId === readerId));
  assert.equal((await call(owner, "DELETE", path)).status, 200);
  for (const auth of [owner, reader]) {
    assert.equal((await call(auth, "GET", path)).status, 404);
    assert.equal((await call(auth, "GET", "/api/boards")).body.boards.length, 0);
  }
  assert.equal((await call(owner, "PUT", path, { revision: 2, document: board.document })).status, 404);
  assert.equal((await call(reader, "POST", `${path}/join-link`, { token: replacement.token })).status, 404);
  assert.notEqual((await call(owner, "POST", "/api/boards", { taskId: "friction-spring" })).body.id, board.id);
  assert.ok((await pool.query("SELECT document,deleted_at FROM boards WHERE id=$1", [board.id])).rows[0].deleted_at);
});

test("saved board live: auth, two slots, durable operations, reconnect, fencing and revocation", { skip }, async (t) => {
  const { call, login, app, pool } = await createHarness(t);
  const owner = await login("telegram", 9001, "Хост"), editor = await login("telegram", 9002, "Редактор"), viewer = await login("telegram", 9003, "Зритель"), stranger = await login("telegram", 9004, "Чужой");
  const ownerId = (await call(owner, "GET", "/api/me")).body.id;
  const editorId = (await call(editor, "GET", "/api/me")).body.id;
  const viewerId = (await call(viewer, "GET", "/api/me")).body.id;
  const board = (await call(owner, "POST", "/api/boards", { title: "Вдвоём" })).body;
  const path = `/api/boards/${board.id}`;
  for (const [userId, role] of [[editorId, "editor"], [viewerId, "viewer"]]) await call(owner, "PUT", `${path}/access`, { userId, role });
  assert.equal((await call(stranger, "POST", `${path}/live-ticket`)).status, 404);
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  async function socket(auth, ticketOverride) {
    const ticket = ticketOverride ?? (await call(auth, "POST", `${path}/live-ticket`)).body.ticket;
    const ws = new WebSocket(`${address.replace("http:", "ws:")}/api/boards/live`);
    const messages = []; let wake;
    ws.on("message", (raw) => { messages.push(JSON.parse(raw.toString())); wake?.(); });
    await new Promise((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });
    t.after(() => ws.terminate());
    const send = (value) => ws.send(JSON.stringify(value));
    async function next(type) {
      const end = Date.now() + 5000;
      while (!messages.some((value) => value.type === type)) {
        if (Date.now() > end) throw new Error(`Timeout ${type}: ${JSON.stringify(messages)}`);
        await new Promise((resolve) => { const timer = setTimeout(resolve, 30); wake = () => { clearTimeout(timer); resolve(); }; });
      }
      return messages.splice(messages.findIndex((value) => value.type === type), 1)[0];
    }
    send({ type: "join", ticket }); return { ws, send, next, ticket };
  }
  const earlyViewer = await socket(viewer); assert.match((await earlyViewer.next("error")).message, /Дождитесь/);
  const host = await socket(owner); const joined = await host.next("joined"); assert.equal(joined.host, true);
  const duplicate = await socket(owner); assert.match((await duplicate.next("error")).message, /вкладке/);
  const replayTicket = await socket(owner, host.ticket); assert.match((await replayTicket.next("error")).message, /устарело/);
  const peer = await socket(editor); assert.equal((await peer.next("joined")).host, false); await host.next("ready"); await peer.next("ready");
  const third = await socket(viewer); assert.match((await third.next("error")).message, /два участника/);
  assert.equal((await call(owner, "PUT", path, { revision: 1, document: board.document })).status, 409);
  host.send({ type: "signal", data: { candidate: "test" } }); assert.deepEqual((await peer.next("signal")).data, { candidate: "test" });
  const patch = [{ collection: "objects", id: "body", kind: "add", value: { id: "body", kind: "block", color: "#ffffff", x: 1 } }];
  const commit = { type: "commit", authorId: editorId, opId: "edit-1", patch };
  host.send(commit); const receipt = await host.next("committed"); assert.equal(receipt.revision, 2);
  host.send(commit); assert.equal((await host.next("committed")).revision, 2);
  assert.equal((await call(editor, "GET", path)).body.document.objects[0].x, 1);
  host.send({ type: "commit", authorId: ownerId, opId: "conflict", patch: [{ collection: "objects", id: "body", kind: "update", fields: [{ path: ["x"], before: 0, after: 5 }] }] });
  assert.match((await host.next("rejected")).message, /поле/);
  peer.ws.close(); await host.next("peer-left");
  const reconnect = await socket(editor); const restored = await reconnect.next("joined");
  assert.equal(restored.epoch, joined.epoch); assert.ok(restored.receipts.includes("edit-1")); assert.equal(restored.revision, 2);
  await host.next("ready");
  // Отзыв доступа инвалидирует DB-fence сразу, не дожидаясь фоновой проверки.
  await call(owner, "PUT", `${path}/access`, { userId: editorId, role: null });
  host.send({ type: "commit", authorId: ownerId, opId: "after-revoke", patch: [] });
  await host.next("ended"); await reconnect.next("ended");
  assert.equal((await call(owner, "GET", path)).body.revision, 2);
  assert.equal((await call(editor, "POST", `${path}/live-ticket`)).status, 404);
  // Зритель может смотреть, но его правку координатор не вправе сохранить.
  const host2 = await socket(owner); await host2.next("joined");
  const observer = await socket(viewer); assert.equal((await observer.next("joined")).role, "viewer");
  host2.send({ type: "commit", authorId: viewerId, opId: "forged-viewer", patch: [] });
  await host2.next("error"); await host2.next("ended"); await observer.next("ended");
  const host3 = await socket(owner); await host3.next("joined");
  const observer2 = await socket(viewer); await observer2.next("joined");
  host3.ws.close(); await observer2.next("ended");
  assert.equal((await call(owner, "PUT", path, { revision: 2, document: (await call(owner, "GET", path)).body.document })).status, 200);
  const state = await pool.query("SELECT live_epoch FROM boards WHERE id=$1", [board.id]); assert.equal(state.rows[0].live_epoch, null);
  const expired = await socket(owner); await expired.next("joined");
  await pool.query("UPDATE boards SET live_until=now()-interval '1 second' WHERE id=$1", [board.id]);
  expired.send({ type: "commit", authorId: ownerId, opId: "stale-lease", patch: [] });
  await expired.next("ended");
  assert.equal((await call(owner, "GET", path)).body.revision, 3);
});

test("доски: один владелец, несколько досок, права участников, отзыв доступа и конфликт версий", { skip }, async (t) => {
  const { call, login, app, pool } = await createHarness(t);
  const owner = await login("telegram", 8001, "Владелец");
  const editor = await login("telegram", 8002, "Редактор");
  const viewer = await login("telegram", 8003, "Читатель");
  const stranger = await login("telegram", 8004, "Посторонний");
  const editorMe = (await call(editor, "GET", "/api/me")).body;
  const viewerMe = (await call(viewer, "GET", "/api/me")).body;
  const board = (await call(owner, "POST", "/api/boards", { taskId: "friction-spring" })).body;
  assert.equal(board.role, "owner");
  assert.ok(board.document.objects.some((item) => item.kind === "solution-template"));
  assert.equal((await call(owner, "POST", "/api/boards", { taskId: "friction-spring" })).body.id, board.id);
  const ownEditorBoard = (await call(editor, "POST", "/api/boards", { taskId: "friction-spring" })).body;
  assert.notEqual(ownEditorBoard.id, board.id);
  const blank = (await call(owner, "POST", "/api/boards", { title: "Семинар" })).body;
  assert.notEqual(blank.id, board.id);
  assert.equal((await call(owner, "GET", "/api/boards")).body.boards.length, 2);
  const path = `/api/boards/${board.id}`;
  assert.equal((await app.inject({ method: "GET", url: path })).statusCode, 401);
  assert.equal((await call(stranger, "GET", path)).status, 404);
  assert.equal((await call(stranger, "GET", "/api/boards")).body.boards.length, 0);
  assert.equal((await call(owner, "PUT", `${path}/access`, { friendCode: editorMe.friendCode, role: "editor" })).status, 200);
  assert.equal((await call(owner, "PUT", `${path}/access`, { friendCode: viewerMe.friendCode, role: "viewer" })).status, 200);
  assert.equal((await call(editor, "GET", path)).body.role, "editor");
  assert.equal((await call(viewer, "GET", path)).body.role, "viewer");
  assert.equal((await call(editor, "GET", "/api/boards")).body.boards.length, 2);
  assert.equal((await call(editor, "PUT", `${path}/access`, { userId: viewerMe.id, role: "editor" })).status, 403);
  assert.equal((await call(viewer, "GET", `${path}/access`)).status, 403);
  const document = { ...board.document, ink: [{ id: "ink", pts: [0, 0, .5, 10, 10, .5] }] };
  assert.equal((await call(viewer, "PUT", path, { revision: 1, document })).status, 403);
  const saved = await call(editor, "PUT", path, { revision: 1, document, ownerId: editorMe.id });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.revision, 2);
  assert.equal(saved.body.ownerId, board.ownerId);
  assert.deepEqual(saved.body.document.ink, document.ink);
  assert.equal((await call(owner, "PUT", path, { revision: 1, document })).status, 409);
  assert.equal((await call(owner, "GET", path)).body.revision, 2);
  await call(owner, "PUT", `${path}/access`, { userId: editorMe.id, role: null });
  assert.equal((await call(editor, "GET", path)).status, 404);
  assert.equal((await call(editor, "PUT", path, { revision: 2, document })).status, 404);
  assert.equal((await call(editor, "GET", "/api/boards")).body.boards.length, 1);
  assert.equal((await call(owner, "PUT", `${path}/access`, { userId: board.ownerId, role: null })).status, 400);
  assert.equal((await call(owner, "PUT", path, { revision: 2, document: {} })).status, 400);
  assert.equal((await call(owner, "PUT", path, { revision: 2, document: { ...document, objects: [{ id: "duplicate" }, { id: "duplicate" }] } })).status, 400);
  assert.equal((await call(owner, "POST", "/api/boards", { taskId: "missing" })).status, 400);
  // Независимое ограничение БД: роль владельца нельзя продублировать в ACL.
  await assert.rejects(pool.query("INSERT INTO board_access(board_id,user_id,role) VALUES ($1,$2,'editor')", [board.id, board.ownerId]));
});

test("учебные группы: роли, приглашение, состав, подписи, выход и доски группы", { skip }, async (t) => {
  const { call, login, pool } = await createHarness(t);
  const teacher = await login("telegram", 7001, "Учитель");
  const coTeacher = await login("telegram", 7005, "Второй учитель");
  const masha = await login("telegram", 7002, "Маша");
  const vanya = await login("telegram", 7003, "Ваня");
  const stranger = await login("telegram", 7004, "Посторонний");
  const me = async (auth) => (await call(auth, "GET", "/api/me")).body;
  const [teacherMe, coTeacherMe, mashaMe, vanyaMe, strangerMe] = [await me(teacher), await me(coTeacher), await me(masha), await me(vanya), await me(stranger)];

  // Группы создают только преподаватели; роль выдаётся в базе.
  assert.equal((await call(masha, "POST", "/api/groups", { title: "Моя группа" })).status, 403);
  await pool.query("UPDATE users SET role='teacher' WHERE id = ANY($1::uuid[])", [[teacherMe.id, coTeacherMe.id]]);
  assert.equal((await call(teacher, "POST", "/api/groups", { title: "   " })).status, 400);
  assert.equal((await call(teacher, "POST", "/api/groups", { title: "Группа", kind: "other" })).status, 400);
  const created = await call(teacher, "POST", "/api/groups", { title: "  ОГЭ-2027,   вторник " });
  assert.equal(created.status, 200);
  const group = created.body;
  assert.equal(group.title, "ОГЭ-2027, вторник");
  assert.equal(group.kind, "class");
  assert.equal(group.role, "teacher");
  assert.equal(group.studentCount, 0);
  assert.equal(group.invite.enabled, true);
  const path = `/api/groups/${group.id}`;

  // Посторонние не видят группу, ссылку и состав.
  assert.equal((await call(stranger, "GET", path)).status, 404);
  assert.equal((await call(stranger, "GET", `${path}/members`)).status, 404);
  assert.equal((await call(stranger, "PUT", `${path}/invite`, { regenerate: true })).status, 404);
  assert.equal((await call(stranger, "GET", "/api/groups")).body.groups.length, 0);
  assert.equal((await call(stranger, "GET", "/api/invites/short")).status, 404);

  // Превью не раскрывает состав и не вступает в группу.
  const preview = await call(masha, "GET", `/api/invites/${group.invite.token}`);
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.body, { title: group.title, kind: "class", teachers: ["Учитель"], alreadyMember: false, groupId: null });
  assert.equal((await call(masha, "GET", "/api/groups")).body.groups.length, 0);

  // Вступление требует согласия.
  const joinPath = `/api/invites/${group.invite.token}/join`;
  assert.equal((await call(masha, "POST", joinPath, {})).status, 400);
  const joined = await call(masha, "POST", joinPath, { consent: true });
  assert.equal(joined.status, 200);
  assert.equal(joined.body.role, "student");
  assert.equal(joined.body.invite, undefined);
  assert.equal((await call(masha, "POST", joinPath, { consent: true })).status, 200);
  await call(vanya, "POST", joinPath, { consent: true });

  // Ученик видит группу и учителя, но не состав, ссылку и настройки.
  const studentList = (await call(masha, "GET", "/api/groups")).body.groups;
  assert.equal(studentList.length, 1);
  assert.equal(studentList[0].studentCount, undefined);
  assert.deepEqual(studentList[0].teachers, ["Учитель"]);
  assert.equal((await call(masha, "GET", `${path}/members`)).status, 403);
  assert.equal((await call(masha, "PATCH", path, { title: "Взлом" })).status, 403);
  assert.equal((await call(masha, "PUT", `${path}/invite`, { regenerate: true })).status, 403);
  assert.equal((await call(masha, "GET", path)).body.invite, undefined);

  // Состав: учитель видит учеников с прогрессом и задаёт личную подпись.
  await pool.query("UPDATE users SET display_name='Маша!' WHERE id=$1", [mashaMe.id]);
  const roster = (await call(teacher, "GET", `${path}/members`)).body.members;
  assert.deepEqual(roster.map((member) => [member.role, member.displayName]), [["teacher", "Учитель"], ["student", "Ваня"], ["student", "Маша!"]]);
  const mashaRow = roster.find((member) => member.userId === mashaMe.id);
  assert.equal(mashaRow.progress.currentStreak, 0);
  assert.equal(roster[0].progress, undefined);
  assert.equal((await call(teacher, "PATCH", `${path}/members/${mashaMe.id}`, { label: "x".repeat(41) })).status, 400);
  assert.equal((await call(teacher, "PATCH", `${path}/members/${teacherMe.id}`, { label: "Я" })).status, 400);
  assert.equal((await call(teacher, "PATCH", `${path}/members/${strangerMe.id}`, { label: "Чужой" })).status, 404);
  assert.equal((await call(teacher, "PATCH", `${path}/members/${mashaMe.id}`, { label: "Маша К." })).body.label, "Маша К.");
  assert.equal((await call(teacher, "GET", `${path}/members`)).body.members.find((member) => member.userId === mashaMe.id).label, "Маша К.");
  assert.equal((await call(teacher, "GET", "/api/groups")).body.groups[0].studentCount, 2);

  assert.equal((await call(masha, "GET", `${path}/oge-progress`)).status, 403);
  const ogeGroup = (await call(teacher, "GET", `${path}/oge-progress`)).body;
  assert.equal(ogeGroup.tasks.length, 22);
  assert.equal(ogeGroup.students.length, 2);
  assert.equal(ogeGroup.tasks[0].number, 1);
  assert.equal((await call(masha, "GET", "/api/me/oge-report")).body.available, false);

  // Приглашение: выключение закрывает вступление, перегенерация отзывает старую ссылку.
  assert.equal((await call(teacher, "PUT", `${path}/invite`, { enabled: false })).body.enabled, false);
  assert.equal((await call(stranger, "POST", joinPath, { consent: true })).status, 404);
  const reopened = (await call(teacher, "PUT", `${path}/invite`, { enabled: true, regenerate: true })).body;
  assert.notEqual(reopened.token, group.invite.token);
  assert.equal((await call(stranger, "POST", joinPath, { consent: true })).status, 404);
  assert.equal((await call(coTeacher, "GET", `/api/invites/${reopened.token}`)).body.alreadyMember, false);

  // Доски группы: только преподаватель создаёт, доступ выводится из членства.
  assert.equal((await call(masha, "POST", "/api/boards", { title: "Чужая", groupId: group.id })).status, 403);
  assert.equal((await call(stranger, "POST", "/api/boards", { title: "Чужая", groupId: group.id })).status, 404);
  assert.equal((await call(teacher, "POST", "/api/boards", { title: "Плохая", groupId: "not-a-uuid" })).status, 400);
  const board = (await call(teacher, "POST", "/api/boards", { title: "Урок во вторник", groupId: group.id })).body;
  assert.equal(board.groupId, group.id);
  const taskBoard = (await call(teacher, "POST", "/api/boards", { taskId: "friction-spring", groupId: group.id })).body;
  const personalTaskBoard = (await call(teacher, "POST", "/api/boards", { taskId: "friction-spring" })).body;
  assert.notEqual(taskBoard.id, personalTaskBoard.id);
  assert.equal((await call(teacher, "POST", "/api/boards", { taskId: "friction-spring", groupId: group.id })).body.id, taskBoard.id);
  const boardPath = `/api/boards/${board.id}`;
  assert.equal((await call(masha, "GET", boardPath)).body.role, "editor");
  assert.equal((await call(stranger, "GET", boardPath)).status, 404);
  assert.equal((await call(masha, "GET", "/api/boards")).body.boards.length, 2);
  assert.equal((await call(masha, "GET", `${path}/boards`)).body.boards.length, 2);
  assert.equal((await call(stranger, "GET", `${path}/boards`)).status, 404);
  assert.equal((await call(masha, "PUT", boardPath, { revision: 1, document: board.document ?? (await call(masha, "GET", boardPath)).body.document })).status, 200);
  assert.equal((await call(masha, "DELETE", boardPath)).status, 403);
  assert.ok((await call(teacher, "GET", "/api/boards/contacts")).body.contacts.some((contact) => contact.userId === vanyaMe.id));

  // Готовую личную доску можно передать группе и вернуть обратно; решает только владелец-преподаватель группы.
  const mine = (await call(teacher, "POST", "/api/boards", { title: "Личная" })).body;
  const minePath = `/api/boards/${mine.id}`;
  assert.equal((await call(masha, "GET", minePath)).status, 404);
  assert.equal((await call(teacher, "PUT", `${minePath}/group`, {})).status, 400);
  assert.equal((await call(teacher, "PUT", `${minePath}/group`, { groupId: "nope" })).status, 400);
  assert.equal((await call(coTeacher, "PUT", `${minePath}/group`, { groupId: group.id })).status, 404);
  assert.equal((await call(teacher, "PUT", `${minePath}/group`, { groupId: group.id })).body.groupId, group.id);
  assert.equal((await call(masha, "GET", minePath)).body.role, "editor");
  assert.equal((await call(masha, "PUT", `${minePath}/group`, { groupId: null })).status, 403);
  assert.equal((await call(teacher, "GET", minePath)).body.groupId, group.id);
  assert.equal((await call(teacher, "PUT", `${minePath}/group`, { groupId: null })).body.groupId, null);
  assert.equal((await call(masha, "GET", minePath)).status, 404);
  assert.equal((await call(masha, "GET", `${path}/boards`)).body.boards.length, 2);
  const duplicate = (await call(teacher, "POST", "/api/boards", { taskId: "friction-spring", groupId: group.id })).body;
  assert.equal(duplicate.id, taskBoard.id);
  assert.equal((await call(teacher, "PUT", `/api/boards/${personalTaskBoard.id}/group`, { groupId: group.id })).status, 409);

  // Исключение и выход сразу закрывают доступ к группе и её доскам; возвращение — только по ссылке.
  assert.equal((await call(teacher, "DELETE", `${path}/members/${teacherMe.id}`)).status, 400);
  assert.equal((await call(teacher, "DELETE", `${path}/members/${vanyaMe.id}`)).status, 200);
  assert.equal((await call(vanya, "GET", path)).status, 404);
  assert.equal((await call(vanya, "GET", boardPath)).status, 404);
  assert.equal((await call(vanya, "GET", "/api/groups")).body.groups.length, 0);
  assert.equal((await call(teacher, "GET", `${path}/members`)).body.members.length, 2);
  assert.equal((await call(teacher, "POST", `${path}/leave`)).status, 400);
  assert.equal((await call(masha, "POST", `${path}/leave`)).status, 200);
  assert.equal((await call(masha, "GET", boardPath)).status, 404);
  assert.equal((await call(masha, "POST", `${path}/leave`)).status, 404);
  const back = await call(masha, "POST", `/api/invites/${reopened.token}/join`, { consent: true });
  assert.equal(back.status, 200);
  assert.equal((await call(masha, "GET", boardPath)).body.role, "editor");
  assert.equal((await call(teacher, "GET", `${path}/members`)).body.members.find((member) => member.userId === mashaMe.id).label, "Маша К.");

  // Чужая ссылка делает вошедшего учеником, даже если он преподаватель; свою группу он по ссылке не теряет.
  const asTeacher = await call(coTeacher, "POST", `/api/invites/${reopened.token}/join`, { consent: true });
  assert.equal(asTeacher.status, 200);
  assert.equal(asTeacher.body.role, "student");
  const own = (await call(coTeacher, "POST", "/api/groups", { title: "Когорта", kind: "cohort" })).body;
  assert.equal(own.kind, "cohort");
  assert.equal((await call(coTeacher, "POST", `/api/invites/${own.invite.token}/join`, { consent: true })).body.role, "teacher");

  // Архив: ученики группу больше не видят, ссылка закрыта, доски группы создавать нельзя.
  const renamed = await call(teacher, "PATCH", path, { title: "Новое имя", kind: "cohort" });
  assert.equal(renamed.body.title, "Новое имя");
  assert.equal(renamed.body.kind, "cohort");
  assert.equal((await call(teacher, "PATCH", path, { title: "" })).status, 400);
  assert.equal((await call(teacher, "PATCH", path, { archived: "yes" })).status, 400);
  const archived = (await call(teacher, "PATCH", path, { archived: true })).body;
  assert.equal(archived.archived, true);
  assert.equal(archived.invite.enabled, false);
  assert.equal((await call(masha, "GET", path)).status, 404);
  assert.equal((await call(masha, "GET", boardPath)).status, 404);
  assert.equal((await call(teacher, "GET", boardPath)).body.role, "owner");
  assert.equal((await call(masha, "GET", "/api/groups")).body.groups.length, 0);
  assert.equal((await call(teacher, "GET", "/api/groups")).body.groups.find((item) => item.id === group.id).archived, true);
  assert.equal((await call(teacher, "POST", "/api/boards", { title: "Поздно", groupId: group.id })).status, 409);
  assert.equal((await call(stranger, "POST", `/api/invites/${reopened.token}/join`, { consent: true })).status, 404);
  assert.equal((await call(teacher, "PATCH", path, { archived: false })).body.archived, false);
  assert.equal((await call(masha, "GET", boardPath)).body.role, "editor");
});

test("роль преподавателя и тестовая группа с ботами", { skip }, async (t) => {
  const { call, login, pool } = await createHarness(t, { DEV_BOTS: "true" });
  const { ensureDevBots } = await import("./devbots.mjs");
  const { setUserRole } = await import("./set-role.mjs");
  await ensureDevBots(pool);
  const user = await login("telegram", 6001, "Новый учитель");
  const me = (await call(user, "GET", "/api/me")).body;
  assert.equal((await call(user, "POST", "/api/groups", { title: "Без роли" })).status, 403);

  // Скрипт выдаёт роль по коду друга (без учёта регистра) и по id; чужих не находит.
  assert.equal(await setUserRole(pool, "no-such-code", "teacher"), null);
  await assert.rejects(setUserRole(pool, me.friendCode, "boss"));
  assert.deepEqual(await setUserRole(pool, me.friendCode.toLowerCase(), "teacher"), { id: me.id, displayName: "Новый учитель", role: "teacher" });
  assert.equal((await call(user, "POST", "/api/groups", { title: "Настоящая" })).status, 200);
  assert.equal((await setUserRole(pool, me.id, "student")).role, "student");

  // Dev-маршрут: роль, группа, боты в составе; повтор ничего не дублирует.
  const first = (await call(user, "POST", "/api/dev/group")).body;
  assert.ok(first.students >= 5);
  assert.equal((await call(user, "GET", "/api/me")).body.role, "teacher");
  assert.equal((await call(user, "POST", "/api/dev/group")).body.id, first.id);
  const members = (await call(user, "GET", `/api/groups/${first.id}/members`)).body.members;
  assert.equal(members.filter((member) => member.role === "student").length, first.students);
  assert.ok(members.some((member) => member.displayName === "Соня" && member.progress.currentStreak === 27));
  assert.equal((await call(user, "GET", "/api/groups")).body.groups.filter((group) => group.title.startsWith("Тестовая")).length, 1);
});

test("роль creator по id мессенджера не задевает остальных", { skip }, async (t) => {
  const { call, login, pool, config } = await createHarness(t, {
    CREATOR_TELEGRAM_IDS: "9001",
    CREATOR_MAX_IDS: "9002",
  });
  const { promoteCreators } = await import("./service.mjs");
  const { setUserRole } = await import("./set-role.mjs");

  const owner = await login("telegram", 9001, "Автор");
  const other = await login("telegram", 9003, "Ученик");
  assert.equal((await call(owner, "GET", "/api/me")).body.role, "creator");
  assert.equal((await call(other, "GET", "/api/me")).body.role, "student");
  assert.equal((await call(owner, "POST", "/api/groups", { title: "Авторская" })).status, 200);
  assert.equal((await call(other, "POST", "/api/groups", { title: "Нет" })).status, 403);

  const teacher = await login("max", 8001, "Учитель");
  const teacherMe = (await call(teacher, "GET", "/api/me")).body;
  assert.equal(teacherMe.role, "student");
  assert.deepEqual(await setUserRole(pool, teacherMe.friendCode, "creator"), {
    id: teacherMe.id, displayName: "Учитель", role: "creator",
  });
  assert.equal((await call(teacher, "POST", "/api/groups", { title: "Через скрипт" })).status, 200);

  const later = await login("max", 7001, "Позже автор");
  await setUserRole(pool, (await call(later, "GET", "/api/me")).body.id, "teacher");
  assert.equal((await call(later, "GET", "/api/me")).body.role, "teacher");
  assert.equal(await promoteCreators(pool, { creatorTelegramIds: [], creatorMaxIds: ["7001"] }), 1);
  assert.equal((await call(later, "GET", "/api/me")).body.role, "creator");
  assert.equal((await call(other, "GET", "/api/me")).body.role, "student");
  assert.equal(await promoteCreators(pool, config), 0);
});

/** Пересоздаёт схему, поднимает приложение с поддельной отправкой сообщений и даёт помощники входа и запросов. */
async function createHarness(t, extraEnv = {}) {
  const pool = createPool(url);
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await migrate(pool, { info() {} });
  await refreshBankCache(pool);

  const sent = [];
  const send = async (_config, channel, target, text) => {
    sent.push({ channel, target, text });
    return true;
  };
  const config = loadConfig({
    DATABASE_URL: url,
    TELEGRAM_WEBHOOK_SECRET: "tg",
    MAX_WEBHOOK_SECRET: "mx",
    TELEGRAM_BOT_USERNAME: "physics_bot",
    ...extraEnv,
  });
  const app = buildApp({ pool, config, send, logger: false });
  t.after(async () => {
    await app.close();
    await pool.end();
  });

  /** Вход: сайт создаёт сессию, пользователь жмёт «Запустить» в боте, сайт получает токен. */
  async function login(channel, providerId, name) {
    const created = (await app.inject({ method: "POST", url: "/api/auth/bot-session" })).json();
    const pending = (await app.inject({ method: "GET", url: `/api/auth/bot-session/${created.token}` })).json();
    assert.equal(pending.status, "pending");
    if (channel === "telegram") {
      await app.inject({
        method: "POST",
        url: "/webhooks/telegram",
        headers: { "x-telegram-bot-api-secret-token": "tg" },
        payload: { message: { text: `/start login_${created.token}`, from: { id: providerId, first_name: name }, chat: { id: providerId } } },
      });
    } else {
      await app.inject({
        method: "POST",
        url: "/webhooks/max",
        headers: { "x-max-bot-api-secret": "mx" },
        payload: { update_type: "bot_started", user: { user_id: providerId, name }, payload: `login_${created.token}` },
      });
    }
    const ready = (await app.inject({ method: "GET", url: `/api/auth/bot-session/${created.token}` })).json();
    assert.equal(ready.status, "ready");
    // Повторный опрос не выдаёт второй токен.
    assert.equal((await app.inject({ method: "GET", url: `/api/auth/bot-session/${created.token}` })).json().status, "expired");
    return { headers: { authorization: `Bearer ${ready.sessionToken}` }, isNew: ready.isNew };
  }
  const call = async (auth, method, path, payload) => {
    const response = await app.inject({ method, url: path, headers: auth.headers, payload });
    return { status: response.statusCode, body: response.json() };
  };

  /** Пользователь нажимает «Запустить» в боте с произвольным параметром start. */
  async function start(channel, providerId, name, payload) {
    if (channel === "telegram") {
      await app.inject({
        method: "POST",
        url: "/webhooks/telegram",
        headers: { "x-telegram-bot-api-secret-token": "tg" },
        payload: { message: { text: `/start ${payload}`, from: { id: providerId, first_name: name }, chat: { id: providerId } } },
      });
    } else {
      await app.inject({
        method: "POST",
        url: "/webhooks/max",
        headers: { "x-max-bot-api-secret": "mx" },
        payload: { update_type: "bot_started", user: { user_id: providerId, name }, payload },
      });
    }
  }

  return { pool, app, config, sent, send, login, call, start };
}

test("полный сценарий: вход через бота, события, друзья, дуэль, лига, напоминание", { skip }, async (t) => {
  const { pool, config, sent, send, login, call } = await createHarness(t);

  const anna = await login("telegram", 1001, "Анна");
  const boris = await login("max", 2002, "Борис");
  assert.equal(anna.isNew, true);
  assert.ok(sent.some((item) => item.channel === "telegram" && /Вход выполнен/.test(item.text)));

  const meAnna = (await call(anna, "GET", "/api/me")).body;
  const meBoris = (await call(boris, "GET", "/api/me")).body;
  assert.equal(meAnna.displayName, "Анна");
  assert.match(meAnna.invite.telegram, /t\.me\/physics_bot\?start=friend_/);

  // Повторный вход тем же аккаунтом Telegram не создаёт второго пользователя.
  const again = await login("telegram", 1001, "Анна");
  assert.equal(again.isNew, false);
  assert.equal((await call(again, "GET", "/api/me")).body.id, meAnna.id);

  /* --- События и идемпотентность --- */
  const question = questionBank[0];
  const answer = { id: "evt-1", type: "answer", payload: { source: "t", questionId: question.id, answerIndex: question.answer } };
  const first = await call(anna, "POST", "/api/events", { events: [answer] });
  assert.equal(first.status, 200);
  assert.equal(first.body.results[0].status, "applied");
  assert.equal(first.body.state.progress.totalImpulse, 10);
  const repeat = await call(anna, "POST", "/api/events", { events: [answer] });
  assert.equal(repeat.body.results[0].status, "duplicate");
  assert.equal(repeat.body.state.progress.totalImpulse, 10, "повтор события не начисляет награду");
  const { rows: ledger } = await pool.query("SELECT currency, amount FROM economy_ledger WHERE user_id = $1", [meAnna.id]);
  assert.deepEqual(ledger, [{ currency: "impulse", amount: 10 }]);

  const bad = await call(anna, "POST", "/api/events", { events: [{ id: "evt-bad", type: "round", payload: { nodeId: "boss-final", correct: 5, total: 5 } }] });
  assert.equal(bad.body.results[0].status, "rejected");
  assert.equal((await call(anna, "POST", "/api/events", { events: [] })).status, 400);

  /* --- Слияние гостевого прогресса: один раз --- */
  const guest = { ...first.body.state, progress: { ...first.body.state.progress, lumens: 500, totalImpulse: 100 } };
  const imported = await call(boris, "POST", "/api/state/import", { state: guest });
  assert.equal(imported.body.imported, true);
  assert.ok(imported.body.state.progress.lumens >= 500);
  assert.equal((await call(boris, "POST", "/api/state/import", { state: guest })).body.imported, false);

  /* --- Друзья и парная серия --- */
  assert.equal((await call(boris, "POST", "/api/friends/accept", { code: meAnna.friendCode })).body.created, true);
  assert.equal((await call(boris, "POST", "/api/friends/accept", { code: meAnna.friendCode })).body.created, false);
  assert.equal((await call(boris, "POST", "/api/friends/accept", { code: meBoris.friendCode })).status, 400, "нельзя добавить себя");
  assert.equal((await call(boris, "POST", "/api/friends/accept", { code: "NOSUCHCODE" })).status, 404);

  const dayEvents = (prefix) =>
    questionBank.slice(1, 6).map((item, index) => ({
      id: `${prefix}-${index}`,
      type: "answer",
      payload: { source: "t", questionId: item.id, answerIndex: item.answer },
    }));
  await call(anna, "POST", "/api/events", { events: dayEvents("anna-day") });
  await call(boris, "POST", "/api/events", { events: dayEvents("boris-day") });
  const friends = (await call(anna, "GET", "/api/friends")).body.friends;
  assert.equal(friends.length, 1);
  assert.equal(friends[0].displayName, "Борис");
  assert.equal(friends[0].doneToday, true);
  assert.equal(friends[0].pairStreak, 1, "оба закрыли день — парная серия началась");

  /* --- Дуэль --- */
  const duel = (await call(anna, "POST", "/api/duels", { friendId: meBoris.id })).body;
  assert.equal(duel.questions.length, 5);
  assert.ok(duel.questions.every((item) => !("answer" in item)), "правильные ответы клиенту не отдаются");
  assert.equal((await call(anna, "POST", "/api/duels", { friendId: meBoris.id })).status, 409);
  assert.ok(sent.some((item) => item.channel === "max" && /дуэль/.test(item.text)));

  const answersOf = (correctCount) =>
    duel.questions.map((item, index) => {
      const full = questionById.get(item.id);
      const right = index < correctCount;
      return { questionId: item.id, answerIndex: right ? full.answer : (full.answer + 1) % full.options.length, ms: 2000 };
    });
  const annaSubmit = await call(anna, "POST", `/api/duels/${duel.id}/submit`, { answers: answersOf(5) });
  assert.equal(annaSubmit.body.finished, false);
  assert.equal((await call(anna, "POST", `/api/duels/${duel.id}/submit`, { answers: answersOf(5) })).status, 409);
  const borisBefore = (await call(boris, "GET", "/api/state")).body.state.progress.lumens;
  const borisSubmit = await call(boris, "POST", `/api/duels/${duel.id}/submit`, { answers: answersOf(2) });
  assert.equal(borisSubmit.body.finished, true);
  assert.equal(borisSubmit.body.winner, "them");
  const annaDuels = (await call(anna, "GET", "/api/duels")).body.duels;
  assert.equal(annaDuels[0].winner, "me");
  assert.equal((await call(boris, "GET", "/api/state")).body.state.progress.lumens, borisBefore, "проигравший не получает награду");
  assert.equal((await call(anna, "GET", "/api/state")).body.state.progress.lumens >= 30, true, "победитель получил Люмены");

  /* --- Лига --- */
  const league = (await call(anna, "GET", "/api/league")).body;
  assert.equal(league.standings.length, 2);
  assert.equal(league.standings.find((row) => row.isMe).displayName, "Анна");

  // Итоги прошлой недели: двигаем неделю назад и подводим итоги.
  await pool.query("UPDATE weekly_leagues SET week_key = '2000-W01'");
  await settleLeagues(pool);
  const tiers = (await pool.query("SELECT display_name, league_tier FROM users ORDER BY display_name")).rows;
  assert.ok(tiers.every((row) => row.league_tier >= 1));
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM weekly_leagues WHERE NOT settled")).rows[0].n, 0);

  /* --- Напоминание о серии --- */
  const evening = new Date();
  evening.setHours(19, 0, 0, 0);
  const tomorrowEvening = new Date(evening.getTime() + 86_400_000);
  sent.length = 0;
  const reminders = await sendStreakReminders(pool, config, tomorrowEvening, send);
  assert.equal(reminders, 2, "обоим пользователям, у которых серия под угрозой");
  assert.ok(sent.every((item) => /под угрозой/.test(item.text)));
  assert.equal(await sendStreakReminders(pool, config, tomorrowEvening, send), 0, "второй раз за день не отправляем");

  /* --- Выход --- */
  assert.equal((await call(anna, "POST", "/api/auth/logout")).status, 200);
  assert.equal((await call(anna, "GET", "/api/me")).status, 401);
});

test("привязка второго мессенджера, выбор канала уведомлений, отвязка и конфликты", { skip }, async (t) => {
  const { pool, sent, login, call, start } = await createHarness(t, {
    TELEGRAM_BOT_TOKEN: "t",
    MAX_BOT_TOKEN: "m",
    MAX_BOT_LINK: "https://max.ru/physics",
  });

  const anna = await login("telegram", 1001, "Анна");
  const me = (await call(anna, "GET", "/api/me")).body;
  assert.deepEqual(me.linked, { max: false, telegram: true });
  assert.deepEqual(me.bots, { max: true, telegram: true });
  assert.equal(me.notifyChannel, "telegram");

  assert.equal((await call(anna, "PUT", "/api/me", { notifyChannel: "max" })).status, 409, "нельзя выбрать непривязанный мессенджер");
  assert.equal((await call(anna, "PUT", "/api/me", { notifyChannel: "icq" })).status, 400);
  assert.equal((await call(anna, "POST", "/api/me/unlink", { channel: "telegram" })).status, 409, "единственный способ входа не отвязать");

  /** Привязка: сайт получает токен, пользователь жмёт «Запустить» в нужном боте. */
  async function link(user, channel, providerId) {
    const created = (await call(user, "POST", "/api/me/link")).body;
    assert.match(created.links[channel], new RegExp(`start=link_${created.token}$`));
    assert.equal((await call(user, "GET", `/api/me/link/${created.token}`)).body.status, "pending");
    await start(channel, providerId, "Имя", `link_${created.token}`);
    return (await call(user, "GET", `/api/me/link/${created.token}`)).body;
  }

  /* --- Успешная привязка MAX к Telegram-аккаунту --- */
  sent.length = 0;
  const linked = await link(anna, "max", 3003);
  assert.deepEqual(linked, { status: "linked", channel: "max" });
  assert.ok(sent.some((item) => item.channel === "max" && /приходят в Telegram/.test(item.text)), "бот объясняет, куда идут уведомления");
  const afterLink = (await call(anna, "GET", "/api/me")).body;
  assert.deepEqual(afterLink.linked, { max: true, telegram: true });
  assert.equal(afterLink.notifyChannel, "telegram", "выбранный канал не меняется сам");

  // Теперь вход через MAX открывает тот же аккаунт.
  const viaMax = await login("max", 3003, "Анна");
  assert.equal(viaMax.isNew, false);
  assert.equal((await call(viaMax, "GET", "/api/me")).body.id, me.id);
  assert.equal((await call(viaMax, "GET", "/api/me")).body.notifyChannel, "telegram", "повторный вход не перебивает выбор");

  // Токен привязки одноразовый и принадлежит создавшему.
  const stray = (await call(anna, "POST", "/api/me/link")).body;
  assert.equal((await call(anna, "GET", `/api/me/link/${stray.token}`)).body.status, "pending");
  const other = await login("telegram", 9009, "Чужой");
  assert.equal((await call(other, "GET", `/api/me/link/${stray.token}`)).body.status, "expired", "чужой токен не виден");

  /* --- Выбор канала и проверочное сообщение --- */
  assert.equal((await call(anna, "PUT", "/api/me", { notifyChannel: "max" })).body.notifyChannel, "max");
  sent.length = 0;
  const test1 = await call(anna, "POST", "/api/me/notify-test");
  assert.equal(test1.status, 200);
  assert.deepEqual(sent.map((item) => [item.channel, item.target]), [["max", "3003"]], "проверка уходит в выбранный мессенджер");
  assert.equal((await call(anna, "POST", "/api/me/notify-test")).status, 429, "частые проверки ограничены");

  /* --- Отвязка: канал уведомлений переключается на оставшийся --- */
  const unlinked = await call(anna, "POST", "/api/me/unlink", { channel: "max" });
  assert.equal(unlinked.status, 200);
  assert.deepEqual(unlinked.body.linked, { max: false, telegram: true });
  assert.equal(unlinked.body.notifyChannel, "telegram");
  assert.equal((await call(anna, "POST", "/api/me/unlink", { channel: "max" })).status, 409, "повторная отвязка");

  /* --- Конфликт: этот MAX принадлежит профилю с прогрессом --- */
  const carl = await login("max", 5005, "Карл");
  const question = questionBank[0];
  await call(carl, "POST", "/api/events", { events: [{ id: "c1", type: "answer", payload: { source: "t", questionId: question.id, answerIndex: question.answer } }] });
  sent.length = 0;
  const conflict = await link(anna, "max", 5005);
  assert.equal(conflict.status, "failed");
  assert.match(conflict.reason, /уже связан с другим профилем/);
  assert.ok(sent.some((item) => item.target === "5005" && /уже связан/.test(item.text)));
  assert.equal((await call(carl, "GET", "/api/me")).status, 200, "чужой аккаунт не пострадал");
  assert.equal((await call(anna, "GET", "/api/me")).body.linked.max, false);

  /* --- Другой аккаунт того же мессенджера уже привязан --- */
  assert.equal((await link(anna, "max", 3003)).status, "linked");
  const wrongPhone = await link(anna, "max", 7007);
  assert.equal(wrongPhone.status, "failed");
  assert.match(wrongPhone.reason, /уже привязан другой аккаунт MAX/);
  await call(anna, "POST", "/api/me/unlink", { channel: "max" });

  /* --- Пустой аккаунт, созданный входом, поглощается --- */
  const dana = await login("max", 6006, "Дана");
  const danaId = (await call(dana, "GET", "/api/me")).body.id;
  const before = (await pool.query("SELECT count(*)::int AS n FROM users")).rows[0].n;
  assert.equal((await link(anna, "max", 6006)).status, "linked");
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM users")).rows[0].n, before - 1);
  assert.equal((await pool.query("SELECT 1 FROM users WHERE id = $1", [danaId])).rowCount, 0);
  assert.equal((await call(dana, "GET", "/api/me")).status, 401, "сессия поглощённого аккаунта закрыта");
  assert.equal((await login("max", 6006, "Дана")).isNew, false);
  assert.equal((await call(anna, "GET", "/api/me")).body.linked.max, true);

  /* --- Просроченная ссылка --- */
  const stale = (await call(anna, "POST", "/api/me/link")).body;
  await pool.query("UPDATE bot_link_tokens SET expires_at = now() - interval '1 minute'");
  sent.length = 0;
  await start("telegram", 1001, "Анна", `link_${stale.token}`);
  assert.equal((await call(anna, "GET", `/api/me/link/${stale.token}`)).body.status, "expired");
  assert.ok(sent.some((item) => /устарела/.test(item.text)));
});

test("журнал попыток: сервер сам проверяет ответы разных типов и пишет аналитику", { skip }, async (t) => {
  const { pool, login, call } = await createHarness(t);
  const user = await login("telegram", 3003, "Вера");
  const me = (await call(user, "GET", "/api/me")).body;
  const question = questionBank.find((item) => item.kind === "single");
  const legacy = { id: "evt-1", type: "answer", payload: { source: "t", questionId: question.id, answerIndex: question.answer } };
  assert.equal((await call(user, "POST", "/api/events", { events: [legacy] })).body.results[0].status, "applied");

  /* --- Журнал попыток: вариант, ответ, время, повторные попытки --- */
  const numeric = questionById.get("n-si-1");
  assert.equal(numeric.kind, "number");
  const numberEvent = (id, response, extra = {}) => ({
    id,
    type: "answer",
    payload: {
      source: "test-math-si", questionId: numeric.id, instanceId: "v1", response, correct: false, seed: 4242,
      sessionId: "s-1", context: "test", durationMs: 8123, hintsUsed: 1, timeLimitSec: 120, ...extra,
    },
  });
  const graded = await call(user, "POST", "/api/events", { events: [
    numberEvent("evt-n1", "15 м/с"),
    numberEvent("evt-n2", "14"),
    numberEvent("evt-n3", "", { skipped: true, correct: true }),
    { id: "evt-n4", type: "answer", payload: { source: "t", questionId: numeric.id, instanceId: "nope", response: "20" } },
  ] });
  assert.deepEqual(graded.body.results.map((item) => item.status), ["applied", "applied", "applied", "rejected"]);
  const { rows: attempts } = await pool.query(
    `SELECT question_id, instance_id, correct, verified, response, score, max_score, first_try, hints_used, skipped, timed_out,
            duration_ms, time_limit_sec, seed, session_id, context, grader_version, question_revision
       FROM skill_attempts WHERE user_id = $1 ORDER BY id`,
    [me.id],
  );
  assert.equal(attempts.length, 4, "legacy answerIndex + три попытки числового вопроса");
  assert.equal(attempts[0].first_try, true);
  assert.equal(attempts[0].instance_id, "base");
  assert.equal(attempts[0].grader_version, "grading-1");
  const [firstTry, secondTry, skippedTry] = attempts.slice(1);
  assert.equal(firstTry.correct, true, "сервер сам проверил число с единицей");
  assert.equal(firstTry.first_try, true);
  assert.equal(firstTry.instance_id, "v1");
  assert.equal(firstTry.response, "15 м/с");
  assert.equal(firstTry.hints_used, 1);
  assert.equal(firstTry.duration_ms, 8123);
  assert.equal(Number(firstTry.seed), 4242);
  assert.equal(firstTry.context, "test");
  assert.equal(firstTry.question_revision, 1);
  assert.equal(secondTry.correct, false);
  assert.equal(secondTry.first_try, false, "повторная попытка по тому же вопросу");
  assert.equal(skippedTry.skipped, true);
  assert.equal(skippedTry.correct, false, "пропуск не засчитывается, даже если клиент прислал correct");

});

test("домашние работы: черновик, публикация, чужая группа 404, сдача, проверка и одно due-напоминание", { skip }, async (t) => {
  const { call, login, pool, config, sent, send } = await createHarness(t, { PUBLIC_SITE_URL: "https://example.test" });
  const teacher = await login("telegram", 7101, "Учитель");
  const masha = await login("telegram", 7102, "Маша");
  const vanya = await login("telegram", 7103, "Ваня");
  const stranger = await login("telegram", 7104, "Чужой");
  const me = async (auth) => (await call(auth, "GET", "/api/me")).body;
  const [teacherMe, mashaMe, vanyaMe] = [await me(teacher), await me(masha), await me(vanya)];
  await pool.query("UPDATE users SET role='teacher' WHERE id=$1", [teacherMe.id]);
  const group = (await call(teacher, "POST", "/api/groups", { title: "ОГЭ вторник" })).body;
  const invite = `/api/invites/${group.invite.token}/join`;
  await call(masha, "POST", invite, { consent: true });
  await call(vanya, "POST", invite, { consent: true });
  await pool.query("UPDATE users SET notify_channel=NULL WHERE id=$1", [vanyaMe.id]);

  const created = await call(teacher, "POST", `/api/groups/${group.id}/assignments`, { title: "  Рычаг  " });
  assert.equal(created.status, 200);
  const assignment = created.body;
  assert.equal(assignment.title, "Рычаг");
  assert.equal(assignment.status, "draft");
  const path = `/api/assignments/${assignment.id}`;
  assert.equal((await call(masha, "GET", `/api/groups/${group.id}/assignments`)).body.assignments.length, 0, "черновик ученикам не виден");
  assert.equal((await call(masha, "GET", path)).status, 404);
  assert.equal((await call(stranger, "GET", path)).status, 404);
  assert.equal((await call(stranger, "GET", `/api/groups/${group.id}/assignments`)).status, 404);
  assert.equal((await call(masha, "POST", `/api/groups/${group.id}/assignments`, { title: "Чужая" })).status, 403);

  const numeric = questionById.get("n-si-1");
  const items = await call(teacher, "PUT", `${path}/items`, { items: [
    { sourceKind: "offline", sourceId: "Измерить температуру чая" },
    { sourceKind: "board_task", sourceId: "friction-spring" },
    { sourceKind: "question", sourceId: numeric.id },
  ] });
  assert.equal(items.status, 200);
  assert.deepEqual(items.body.items.map((item) => item.sourceKind), ["question", "board_task", "offline"]);
  const [autoItem, boardItem, offlineItem] = items.body.items;
  assert.equal(autoItem.mode, "auto");
  assert.equal(boardItem.mode, "board_guided");
  assert.equal(offlineItem.mode, "offline");

  const empty = (await call(teacher, "POST", `/api/groups/${group.id}/assignments`, { title: "Пустая" })).body;
  assert.equal((await call(teacher, "POST", `/api/assignments/${empty.id}/publish`)).status, 400);

  sent.length = 0;
  const published = await call(teacher, "POST", `${path}/publish`);
  assert.equal(published.status, 200);
  assert.equal(published.body.status, "published");
  assert.equal((await call(teacher, "PUT", `${path}/items`, { items: [{ sourceKind: "offline", sourceId: "Поздно" }] })).status, 409);
  assert.equal((await call(masha, "PUT", `${path}/items`, { items: [] })).status, 403);
  assert.equal((await call(teacher, "PATCH", path, { title: "Новое имя" })).status, 409);
  assert.equal(sent.length, 1, "Ваня без канала не ломает публикацию, Маше уходит сообщение");
  assert.equal(sent[0].target, "7102");
  assert.match(sent[0].text, /Рычаг/);
  assert.match(sent[0].text, /\[домашнюю работу\]\(https:\/\/example\.test\/homework\/\?id=/);
  await pool.query("UPDATE users SET notify_channel='telegram' WHERE id=$1", [vanyaMe.id]);
  assert.equal((await call(masha, "GET", `/api/groups/${group.id}/assignments`)).body.assignments.length, 1);
  assert.equal((await call(masha, "GET", path)).status, 200);

  assert.equal((await call(masha, "POST", `${path}/items/${autoItem.id}/submit`)).status, 400);
  assert.equal((await call(masha, "POST", `${path}/items/${offlineItem.id}/submit`)).status, 200);
  assert.equal((await call(masha, "POST", `${path}/items/${offlineItem.id}/submit`)).status, 409);
  assert.equal((await call(teacher, "POST", `${path}/items/${offlineItem.id}/review`, { action: "return", userId: mashaMe.id })).status, 400);
  assert.equal((await call(teacher, "POST", `${path}/items/${offlineItem.id}/review`, { action: "return", userId: mashaMe.id, note: "   " })).status, 400);
  assert.equal((await call(teacher, "POST", `${path}/items/${offlineItem.id}/review`, { action: "return", userId: mashaMe.id, note: "а".repeat(401) })).status, 400);
  const returned = await call(teacher, "POST", `${path}/items/${offlineItem.id}/review`, { action: "return", userId: mashaMe.id, note: "  Не учтена сила трения  " });
  assert.equal(returned.status, 200);
  const returnedItem = (await call(masha, "GET", path)).body.items.find((item) => item.id === offlineItem.id);
  assert.equal(returnedItem.status, "returned");
  assert.equal(returnedItem.reviewNote, "Не учтена сила трения");
  const vanyaItem = (await call(vanya, "GET", path)).body.items.find((item) => item.id === offlineItem.id);
  assert.equal(vanyaItem.status, "open");
  assert.equal(vanyaItem.reviewNote, null, "чужое пояснение ученику не показывается");
  const teacherAfterReturn = (await call(teacher, "GET", `${path}/progress`)).body;
  const mashaReturned = teacherAfterReturn.students.find((row) => row.userId === mashaMe.id).items.find((item) => item.itemId === offlineItem.id);
  assert.equal(mashaReturned.reviewNote, "Не учтена сила трения");
  assert.equal((await call(masha, "POST", `${path}/items/${offlineItem.id}/submit`)).status, 200);
  const resubmitted = (await call(masha, "GET", path)).body.items.find((item) => item.id === offlineItem.id);
  assert.equal(resubmitted.status, "submitted");
  assert.equal(resubmitted.reviewNote, null, "повторная сдача стирает пояснение");
  assert.equal((await call(teacher, "POST", `${path}/items/${offlineItem.id}/review`, { action: "confirm", userId: mashaMe.id, note: "лишнее" })).status, 200);
  assert.equal((await call(masha, "POST", `${path}/items/${boardItem.id}/submit`)).status, 400);
  assert.equal((await call(teacher, "POST", `${path}/items/${boardItem.id}/review`, { action: "confirm", userId: mashaMe.id })).status, 400);
  assert.equal((await call(stranger, "POST", "/api/boards", { taskId: "friction-spring", assignmentId: assignment.id, itemId: boardItem.id })).status, 404);
  const homeworkBoard = (await call(masha, "POST", "/api/boards", { taskId: "friction-spring", assignmentId: assignment.id, itemId: boardItem.id })).body;
  assert.equal(homeworkBoard.assignmentItemId, boardItem.id);
  assert.equal((await call(masha, "POST", "/api/boards", { taskId: "friction-spring", assignmentId: assignment.id, itemId: boardItem.id })).body.id, homeworkBoard.id);
  const practiceBoard = (await call(masha, "POST", "/api/boards", { taskId: "friction-spring" })).body;
  assert.notEqual(practiceBoard.id, homeworkBoard.id);
  const boardPath = `/api/boards/${homeworkBoard.id}`;
  assert.equal((await call(teacher, "GET", boardPath)).status, 404);
  assert.equal((await call(vanya, "GET", boardPath)).status, 404);
  assert.equal((await call(stranger, "GET", boardPath)).status, 404);
  assert.equal((await call(masha, "PUT", `${boardPath}/link`, { role: "viewer" })).status, 403);
  assert.equal((await call(masha, "PUT", `${boardPath}/access`, { userId: vanyaMe.id, role: "editor" })).status, 403);
  assert.equal((await call(masha, "POST", `${boardPath}/live-ticket`)).status, 403);
  assert.equal((await call(masha, "POST", `${path}/items/${boardItem.id}/check-board`)).body.complete, false);
  const filled = fillGuidedDocument(homeworkBoard.document);
  assert.equal((await call(masha, "PUT", boardPath, { revision: homeworkBoard.revision, document: filled })).status, 200);
  assert.equal((await call(masha, "POST", `${path}/items/${boardItem.id}/check-board`)).body.status, "confirmed");
  assert.equal((await call(stranger, "POST", `${path}/items/${boardItem.id}/check-board`)).status, 404);

  const graded = await call(masha, "POST", "/api/events", { events: [{
    id: "hw-n1", type: "answer",
    payload: {
      source: "homework", questionId: numeric.id, instanceId: "v1", response: "15 м/с",
      sessionId: "hw-1", context: `homework:${assignment.id}:${autoItem.id}`, durationMs: 1200,
    },
  }] });
  assert.equal(graded.body.results[0].status, "applied");
  const mine = (await call(masha, "GET", `${path}/progress`)).body;
  assert.equal(mine.role, "student");
  assert.equal(mine.completed, true);
  const teacherProgress = (await call(teacher, "GET", `${path}/progress`)).body;
  assert.equal(teacherProgress.role, "teacher");
  assert.equal(teacherProgress.students.find((row) => row.userId === mashaMe.id).completed, true);
  assert.equal(teacherProgress.students.find((row) => row.userId === vanyaMe.id).completed, false);
  assert.equal((await call(stranger, "GET", `${path}/progress`)).status, 404);

  const now = new Date();
  now.setHours(19, 0, 0, 0);
  const due = new Date(now.getTime() + 86_400_000);
  due.setHours(12, 0, 0, 0);
  await pool.query("UPDATE assignments SET due_at=$2 WHERE id=$1", [assignment.id, due]);
  sent.length = 0;
  assert.equal(await sendHomeworkDueReminders(pool, config, now, send), 1, "только Ване: Маша уже всё сдала");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].target, "7103");
  assert.match(sent[0].text, /Завтра срок сдачи/);
  assert.match(sent[0].text, /\[домашнюю работу\]\(https:\/\/example\.test\/homework\/\?id=/);
  assert.equal(await sendHomeworkDueReminders(pool, config, now, send), 0, "второй раз за день не дублируем");

  let failed = true;
  const flaky = async (...args) => {
    if (failed) { failed = false; return false; }
    return send(...args);
  };
  await pool.query("DELETE FROM notification_log WHERE kind='homework_due'");
  sent.length = 0;
  assert.equal(await sendHomeworkDueReminders(pool, config, now, flaky), 0, "неуспешная отправка снимает лог");
  assert.equal(await sendHomeworkDueReminders(pool, config, now, flaky), 1, "следующий тик повторяет");
});

test("банк задач: публичное чтение, права creator, 409, архив и идемпотентный seed", { skip }, async (t) => {
  const { call, login, app, pool } = await createHarness(t);
  const student = await login("telegram", 8801, "Ученик");
  const teacher = await login("telegram", 8802, "Учитель");
  const author = await login("telegram", 8803, "Автор");
  const teacherId = (await call(teacher, "GET", "/api/me")).body.id;
  const authorId = (await call(author, "GET", "/api/me")).body.id;
  await pool.query("UPDATE users SET role='teacher' WHERE id=$1", [teacherId]);
  await pool.query("UPDATE users SET role='creator' WHERE id=$1", [authorId]);

  assert.equal((await app.inject({ method: "GET", url: "/api/bank/items" })).statusCode, 200);
  const seeded = await seedBank(pool, { log() {} });
  await refreshBankCache(pool);
  assert.ok(seeded.inserted > 0);
  const list = (await app.inject({ method: "GET", url: "/api/bank/items" })).json();
  assert.ok(list.items.length > 0);
  assert.equal("payload" in list.items[0], false, "список без ответов");

  const created = {
    id: "it-bank-demo",
    kind: "single",
    title: "Демо",
    statement: "Что измеряют динамометром?",
    explanation: "Силу.",
    sectionId: "mechanics",
    payload: { options: ["Массу", "Силу"], answer: 1 },
  };
  assert.equal((await call(student, "POST", "/api/bank/items", created)).status, 403);
  assert.equal((await call(teacher, "POST", "/api/bank/items", created)).status, 403);
  assert.equal((await call(student, "GET", `/api/bank/items/${created.id}/analytics`)).status, 403);
  const saved = await call(author, "POST", "/api/bank/items", created);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.item.payload.answer, 1);

  const stale = await call(author, "PATCH", `/api/bank/items/${created.id}`, { baseRevision: 0, statement: "устарело" });
  assert.equal(stale.status, 409);
  const updated = await call(author, "PATCH", `/api/bank/items/${created.id}`, {
    baseRevision: saved.body.item.revision,
    statement: "Что измеряют пружинным динамометром?",
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.item.revision, saved.body.item.revision + 1);

  const again = await seedBank(pool, { log() {} });
  assert.equal(again.inserted, 0);
  const afterSeed = (await call(author, "GET", `/api/bank/items/${created.id}`)).body.item;
  assert.equal(afterSeed.statement, "Что измеряют пружинным динамометром?", "seed не затирает правку автора");

  assert.equal((await call(author, "DELETE", `/api/bank/items/${created.id}`)).status, 200);
  assert.equal((await app.inject({ method: "GET", url: `/api/bank/items/${created.id}` })).statusCode, 404);
  const restored = await call(author, "POST", `/api/bank/items/${created.id}/restore`);
  assert.equal(restored.status, 200);
  assert.equal(restored.body.item.status, "draft");

  // Сцена: сохранение с ревизией, конфликт, откат к ревизии со сценой
  const sceneA = { format: "physics-canvas", version: 1, objects: [{ id: "card", kind: "task-card" }] };
  const sceneB = { format: "physics-canvas", version: 1, objects: [{ id: "card", kind: "task-card" }, { id: "b1", kind: "block" }] };
  const revBefore = (await call(author, "GET", `/api/bank/items/${created.id}`)).body.item.revision;
  assert.equal((await call(student, "PUT", `/api/bank/items/${created.id}/scene`, { document: sceneA, baseRevision: revBefore })).status, 403);
  const putA = await call(author, "PUT", `/api/bank/items/${created.id}/scene`, { document: sceneA, baseRevision: revBefore });
  assert.equal(putA.status, 200);
  assert.equal(putA.body.item.revision, revBefore + 1);
  assert.equal((await call(author, "PUT", `/api/bank/items/${created.id}/scene`, { document: sceneB, baseRevision: revBefore })).status, 409);
  const putB = await call(author, "PUT", `/api/bank/items/${created.id}/scene`, { document: sceneB, baseRevision: putA.body.item.revision });
  assert.equal(putB.status, 200);
  const back = await call(author, "POST", `/api/bank/items/${created.id}/revisions/${putA.body.item.revision}/restore`);
  assert.equal(back.status, 200);
  assert.equal(back.body.item.revision, putB.body.item.revision + 1, "восстановление — новая ревизия");
  const sceneNow = (await call(author, "GET", `/api/bank/items/${created.id}/scene`)).body;
  assert.equal(sceneNow.scene.objects.length, 1, "вернулась сцена из выбранной ревизии");

  // Постраничная выдача не дублирует страницы; фасеты считаются без собственного фильтра
  const page1 = (await app.inject({ method: "GET", url: "/api/bank/items?limit=5" })).json();
  assert.ok(page1.nextCursor);
  const page2 = (await app.inject({ method: "GET", url: `/api/bank/items?limit=5&cursor=${page1.nextCursor}` })).json();
  const ids1 = new Set(page1.items.map((item) => item.id));
  assert.ok(page2.items.every((item) => !ids1.has(item.id)));
  const allFacets = (await app.inject({ method: "GET", url: "/api/bank/facets" })).json();
  const kindFacets = (await app.inject({ method: "GET", url: "/api/bank/facets?kind=number" })).json();
  assert.deepEqual(kindFacets.kinds, allFacets.kinds);
});



test("очередь Telegram для ретранслятора: постановка, секрет, выдача и подтверждение", { skip }, async (t) => {
  const { app, config } = await createHarness(t, { TELEGRAM_RELAY: "true", TELEGRAM_BOT_TOKEN: "x" });
  const outbox = (headers = { "x-telegram-bot-api-secret-token": "tg" }) =>
    app.inject({ method: "GET", url: "/relay/telegram/outbox", headers });

  assert.equal(await sendBotMessage(config, "telegram", 42, "Привет"), true, "в режиме ретранслятора сообщение уходит в очередь");
  assert.equal((await outbox({ "x-telegram-bot-api-secret-token": "чужой" })).statusCode, 401);
  const { messages } = (await outbox()).json();
  assert.deepEqual(messages.map(({ chatId, text }) => ({ chatId, text })), [{ chatId: "42", text: "Привет" }]);

  const ack = await app.inject({
    method: "POST",
    url: "/relay/telegram/outbox/ack",
    headers: { "x-telegram-bot-api-secret-token": "tg" },
    payload: { results: [{ id: messages[0].id, ok: true }] },
  });
  assert.equal(ack.statusCode, 200);
  assert.deepEqual((await outbox()).json().messages, [], "подтверждённое сообщение второй раз не выдаётся");
});

test("ученики без группы: личное имя, аналитика, персональная домашка и изоляция получателя", { skip }, async (t) => {
  const { call, login, pool, config, sent, send } = await createHarness(t);
  const teacher = await login("telegram", 8201, "Учитель");
  const otherTeacher = await login("telegram", 8202, "Другой учитель");
  const student = await login("telegram", 8203, "Маша");
  const stranger = await login("telegram", 8204, "Ваня");
  const me = async (auth) => (await call(auth, "GET", "/api/me")).body;
  const [teacherMe, otherMe, studentMe, strangerMe] = await Promise.all([me(teacher), me(otherTeacher), me(student), me(stranger)]);
  await pool.query("UPDATE users SET role='teacher' WHERE id = ANY($1::uuid[])", [[teacherMe.id, otherMe.id]]);
  const path = `/api/students/${studentMe.id}`;
  assert.equal((await call(student, "GET", "/api/students")).status, 403);
  assert.equal((await call(teacher, "GET", `${path}/oge-progress`)).status, 404);
  assert.equal((await call(teacher, "PATCH", path, { label: "Чужое имя" })).status, 404);
  assert.equal((await call(teacher, "POST", `${path}/assignments`, { title: "Чужая" })).status, 404);
  await call(teacher, "POST", "/api/friends/accept", { code: studentMe.friendCode });
  await call(otherTeacher, "POST", "/api/friends/accept", { code: studentMe.friendCode });
  await call(teacher, "POST", "/api/friends/accept", { code: otherMe.friendCode });
  assert.equal((await call(teacher, "GET", "/api/students")).body.students.length, 1, "учителя не попадают в ученики");
  assert.equal((await call(student, "PATCH", path, { label: "Имя" })).status, 403);
  assert.equal((await call(teacher, "PATCH", path, { label: "а".repeat(41) })).status, 400);
  assert.equal((await call(teacher, "PATCH", path, { label: 17 })).status, 400);
  assert.equal((await call(teacher, "PATCH", path, { label: "  Мария   К.  " })).body.label, "Мария К.");
  assert.equal((await call(teacher, "GET", "/api/students")).body.students[0].label, "Мария К.");
  assert.equal((await call(otherTeacher, "GET", "/api/students")).body.students[0].label, null);
  assert.equal((await me(student)).displayName, "Маша", "личное имя не меняет профиль ученика");
  const emptyProgress = (await call(teacher, "GET", `${path}/oge-progress`)).body;
  assert.equal(emptyProgress.tasks.length, 22);
  assert.equal(emptyProgress.student.label, "Мария К.");
  assert.equal(emptyProgress.student.hasAutoAttempts, false);
  assert.equal((await call(stranger, "GET", `${path}/oge-progress`)).status, 403);
  assert.equal((await call(student, "POST", `${path}/assignments`, { title: "Нельзя" })).status, 403);
  assert.equal((await call(teacher, "POST", `${path}/assignments`, { title: " " })).status, 400);
  const created = await call(teacher, "POST", `${path}/assignments`, { title: "Личная практика" });
  assert.equal(created.status, 200);
  assert.equal(created.body.groupId, null);
  assert.equal(created.body.studentId, studentMe.id);
  assert.equal((await pool.query("SELECT count(*)::int AS count FROM groups")).rows[0].count, 0, "скрытая группа не создаётся");
  const homework = `/api/assignments/${created.body.id}`;
  assert.equal((await call(teacher, "GET", `${path}/assignments`)).body.assignments.length, 1);
  assert.equal((await call(otherTeacher, "GET", `${path}/assignments`)).body.assignments.length, 0);
  assert.equal((await call(student, "GET", "/api/me/assignments")).body.assignments.length, 0);
  assert.equal((await call(student, "GET", homework)).status, 404);
  assert.equal((await call(teacher, "POST", `${homework}/publish`)).status, 400);
  const prepared = await call(teacher, "PUT", `${homework}/items`, { items: [
    { sourceKind: "question", sourceId: "v2-06" },
    { sourceKind: "board_task", sourceId: "variant-11-task-21" },
    { sourceKind: "offline", sourceId: "Измерить объём воды" },
  ] });
  assert.equal(prepared.status, 200);
  const [auto, board, offline] = prepared.body.items;
  for (const auth of [otherTeacher, stranger]) {
    assert.equal((await call(auth, "GET", homework)).status, 404);
    assert.equal((await call(auth, "PATCH", homework, { title: "Чужая правка" })).status, 404);
    assert.equal((await call(auth, "PUT", `${homework}/items`, { items: [] })).status, 404);
    assert.equal((await call(auth, "POST", `${homework}/publish`)).status, 404);
  }
  sent.length = 0;
  assert.equal((await call(teacher, "POST", `${homework}/publish`)).status, 200);
  assert.deepEqual(sent.map((message) => message.target), ["8203"], "публикация отправляется только получателю");
  assert.equal((await call(teacher, "POST", `${homework}/publish`)).status, 409);
  assert.equal((await call(teacher, "PUT", `${homework}/items`, { items: [] })).status, 409);
  assert.equal((await call(student, "GET", homework)).status, 200);
  assert.equal((await call(student, "GET", "/api/me/assignments")).body.assignments.length, 1);
  assert.equal((await call(stranger, "GET", "/api/me/assignments")).body.assignments.length, 0);
  assert.equal((await call(student, "PATCH", homework, { dueAt: null })).status, 403);
  for (const auth of [otherTeacher, stranger]) {
    assert.equal((await call(auth, "GET", `${homework}/progress`)).status, 404);
    assert.equal((await call(auth, "POST", `${homework}/items/${offline.id}/submit`)).status, 404);
    assert.equal((await call(auth, "POST", `${homework}/items/${offline.id}/review`, { action: "confirm", userId: studentMe.id })).status, 404);
  }
  const now = new Date();
  now.setHours(19, 0, 0, 0);
  const due = new Date(now.getTime() + 86_400_000);
  assert.equal((await call(teacher, "PATCH", homework, { dueAt: due.toISOString() })).status, 200);
  sent.length = 0;
  assert.equal(await sendHomeworkDueReminders(pool, config, now, send), 1);
  assert.deepEqual(sent.map((message) => message.target), ["8203"]);
  assert.equal(await sendHomeworkDueReminders(pool, config, now, send), 0);
  assert.equal((await call(student, "POST", `${homework}/items/${offline.id}/submit`)).status, 200);
  assert.equal((await call(teacher, "POST", `${homework}/items/${offline.id}/review`, { action: "confirm", userId: strangerMe.id })).status, 404);
  assert.equal((await call(teacher, "POST", `${homework}/items/${offline.id}/review`, { action: "return", userId: studentMe.id, note: "Укажи единицы" })).status, 200);
  assert.equal((await call(student, "GET", homework)).body.items.find((item) => item.id === offline.id).reviewNote, "Укажи единицы");
  assert.equal((await call(student, "POST", `${homework}/items/${offline.id}/submit`)).status, 200);
  assert.equal((await call(teacher, "POST", `${homework}/items/${offline.id}/review`, { action: "confirm", userId: studentMe.id })).status, 200);
  assert.equal((await call(student, "POST", `${homework}/items/${board.id}/submit`)).status, 400);
  const personalBoard = (await call(student, "POST", "/api/boards", { taskId: "variant-11-task-21", assignmentId: created.body.id, itemId: board.id })).body;
  assert.equal((await call(teacher, "GET", `/api/boards/${personalBoard.id}`)).status, 404);
  assert.equal((await call(student, "PUT", `/api/boards/${personalBoard.id}`, { revision: personalBoard.revision, document: fillGuidedDocument(personalBoard.document) })).status, 200);
  assert.equal((await call(student, "POST", `${homework}/items/${board.id}/check-board`)).body.status, "confirmed");
  const event = { type: "answer", payload: { source: "homework", questionId: "v2-06", instanceId: "base", response: "30", sessionId: "personal-hw", context: `homework:${created.body.id}:${auto.id}`, durationMs: 1200 } };
  await call(stranger, "POST", "/api/events", { events: [{ ...event, id: "forged-personal-hw" }] });
  assert.equal((await pool.query("SELECT count(*)::int AS count FROM assignment_progress WHERE user_id = $1", [strangerMe.id])).rows[0].count, 0, "чужая попытка не подтверждает личное ДЗ");
  assert.equal((await call(student, "POST", "/api/events", { events: [{ ...event, id: "personal-hw" }] })).body.results[0].status, "applied");
  assert.equal((await call(student, "GET", `${homework}/progress`)).body.completed, true);
  const progress = (await call(teacher, "GET", `${homework}/progress`)).body;
  assert.equal(progress.students.length, 1);
  assert.equal(progress.students[0].completed, true);
  assert.equal(progress.students[0].label, "Мария К.");
  assert.equal((await call(student, "GET", "/api/me/assignments")).body.assignments[0].myCompleted, true);
  const analytics = (await call(teacher, "GET", `${path}/oge-progress`)).body;
  assert.ok(analytics.tasks.some((task) => task.total > 0));
  assert.ok(analytics.tasks.flatMap((task) => task.items).some((item) => item.id === "variant-11-task-21" && item.status === "submitted_ungraded"));
  await pool.query("DELETE FROM notification_log WHERE kind='homework_due'");
  assert.equal(await sendHomeworkDueReminders(pool, config, now, send), 0, "завершённую работу не напоминаем");
  assert.equal((await call(teacher, "PATCH", homework, { status: "closed" })).status, 200);
  assert.equal((await call(student, "POST", `${homework}/items/${offline.id}/submit`)).status, 409);
  assert.equal((await call(teacher, "PATCH", path, { label: null })).body.label, null);
  assert.equal((await call(teacher, "GET", "/api/students")).body.students[0].label, null);
});

test("ai-creator: вечный токен правит банк и тесты, группы закрыты, отзыв гасит доступ", { skip }, async (t) => {
  const { call, login, app, pool } = await createHarness(t);
  const teacher = await login("telegram", 8811, "Учитель");
  const teacherId = (await call(teacher, "GET", "/api/me")).body.id;
  await pool.query("UPDATE users SET role='teacher' WHERE id=$1", [teacherId]);
  await seedBank(pool, { log() {} });
  await seedTests(pool, { log() {} });

  const issued = await issueAiToken(pool, "test-agent");
  const ai = { headers: { authorization: `Bearer ${issued.token}` } };
  const me = await call(ai, "GET", "/api/me");
  assert.equal(me.status, 200);
  assert.equal(me.body.role, "ai-creator");

  await expireDuelsAndSessions(pool);
  assert.equal((await call(ai, "GET", "/api/me")).status, 200, "токен не истекает вместе с сессиями");

  const created = {
    id: "it-ai-bank-demo",
    kind: "single",
    title: "Демо ИИ",
    statement: "Что измеряют динамометром?",
    explanation: "Силу.",
    sectionId: "mechanics",
    payload: { options: ["Массу", "Силу"], answer: 1 },
  };
  assert.equal((await call(teacher, "POST", "/api/bank/items", created)).status, 403);
  const saved = await call(ai, "POST", "/api/bank/items", created);
  assert.equal(saved.status, 200);
  const draftList = await call(ai, "GET", "/api/bank/items?status=draft");
  assert.equal(draftList.status, 200);
  assert.ok(draftList.body.items.some((item) => item.id === created.id));
  assert.equal((await app.inject({ method: "GET", url: `/api/bank/items/${created.id}` })).statusCode, 404);

  const listed = await call(ai, "GET", "/api/tests");
  assert.equal(listed.status, 200);
  const math = listed.body.tests.find((item) => item.id === "math-si");
  assert.ok(math);
  const stale = await call(ai, "PATCH", "/api/tests/math-si", { baseRevision: 0, title: "устарело" });
  assert.equal(stale.status, 409);
  const patched = await call(ai, "PATCH", "/api/tests/math-si", { baseRevision: math.revision, title: "Математика ИИ" });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.test.title, "Математика ИИ");
  const again = await seedTests(pool, { log() {} });
  assert.equal(again.inserted, 0);
  assert.equal((await call(ai, "GET", "/api/tests/math-si")).body.test.title, "Математика ИИ", "seed не затирает правку");

  const publicTests = (await app.inject({ method: "GET", url: "/api/tests" })).json();
  assert.equal(publicTests.tests.find((item) => item.id === "math-si").title, "Математика ИИ");
  assert.equal("revision" in publicTests.tests[0], false);

  assert.equal((await call(ai, "POST", "/api/groups", { title: "Чужая", kind: "class" })).status, 403);
  assert.equal((await call(ai, "GET", "/api/students")).status, 403);

  assert.equal(await revokeAiTokens(pool, { name: "test-agent" }), 1);
  assert.equal((await call(ai, "GET", "/api/me")).status, 401);
  assert.equal((await call(ai, "POST", "/api/bank/items", { ...created, id: "it-ai-bank-demo-2" })).status, 401);
});
