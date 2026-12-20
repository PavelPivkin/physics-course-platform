import assert from "node:assert/strict";
import test from "node:test";
import { WebSocket } from "ws";
import { createHarness, skipIntegration as skip } from "./test-harness.mjs";

/**
 * Групповая доска на настоящем PostgreSQL и настоящих сокетах.
 * Запуск: TEST_DATABASE_URL=postgres://localhost/physics_test npm run test:server
 */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const add = (id, extra = {}) => [{ collection: "objects", id, kind: "add", value: { id, kind: "block", color: "#ffffff", x: 0, y: 0, ...extra } }];
const setX = (id, before, after) => [{ collection: "objects", id, kind: "update", fields: [{ path: ["x"], before, after }] }];

async function setup(t, { env = {}, students = 2, viewers = 1 } = {}) {
  const harness = await createHarness(t, env);
  const { call, login, app } = harness;
  const owner = await login("telegram", 7001, "Преподаватель");
  const people = { owner };
  const ids = { owner: (await call(owner, "GET", "/api/me")).body.id };
  const board = (await call(owner, "POST", "/api/boards", { title: "Группа" })).body;
  const path = `/api/boards/${board.id}`;
  const names = [...Array.from({ length: students }, (_, index) => [`s${index + 1}`, "editor"]), ...Array.from({ length: viewers }, (_, index) => [`v${index + 1}`, "viewer"])];
  for (const [index, [name, role]] of names.entries()) {
    people[name] = await login("telegram", 7100 + index, name);
    ids[name] = (await call(people[name], "GET", "/api/me")).body.id;
    await call(owner, "PUT", `${path}/access`, { userId: ids[name], role });
  }
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  const sockets = [];
  t.after(() => { for (const item of sockets) item.ws.terminate(); });

  async function connect(auth, { resume, mode = "group", ticket: override, idle = false } = {}) {
    const ticket = override ?? (await call(auth, "POST", `${path}/live-ticket`, { mode })).body.ticket;
    const ws = new WebSocket(`${address.replace("http:", "ws:")}/api/boards/live${mode === "group" ? "?mode=group" : ""}`);
    const messages = []; let wake; let closed = null;
    ws.on("message", (raw, binary) => { messages.push(binary ? { type: "binary", data: raw } : JSON.parse(raw.toString())); wake?.(); });
    ws.on("close", (code) => { closed = code; wake?.(); });
    await new Promise((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });
    const client = {
      ws, messages, ticket,
      get closed() { return closed; },
      send: (value) => ws.send(JSON.stringify(value)),
      async next(type, { timeout = 4000, match = () => true } = {}) {
        const end = Date.now() + timeout;
        for (;;) {
          const index = messages.findIndex((value) => value.type === type && match(value));
          if (index >= 0) return messages.splice(index, 1)[0];
          if (Date.now() > end) throw new Error(`Timeout ${type}: ${JSON.stringify(messages).slice(0, 600)}`);
          await new Promise((resolve) => { wake = resolve; setTimeout(resolve, 50); });
        }
      },
      async closedWith(timeout = 4000) {
        const end = Date.now() + timeout;
        while (closed === null) { if (Date.now() > end) throw new Error("Сокет не закрылся"); await sleep(20); }
        return closed;
      },
      join() { client.send({ type: "join", ticket, ...(resume ? { resume } : {}) }); return client; },
      async joined() { client.join(); return client.next("joined"); },
      propose(opId, patch) { client.send({ type: "propose", opId, patch }); },
    };
    // Живой участник шлёт heartbeat; `idle: true` изображает вкладку, где никто ничего не делает.
    if (!idle) {
      const beat = setInterval(() => { if (ws.readyState === WebSocket.OPEN) client.send({ type: "hb", active: true }); else clearInterval(beat); }, 250);
      beat.unref();
    }
    sockets.push(client);
    return client;
  }
  return { ...harness, ...people, ids, board, path, connect, address };
}

test("групповая доска: порядок правок, LWW по полям, дедупликация, зритель, эфемерные данные и отложенная запись", { skip }, async (t) => {
  const { call, owner, s1, s2, v1, connect, ids, path, pool, board } = await setup(t);

  // Начать сессию может только ведущий.
  const early = await connect(s1); early.join(); assert.match((await early.next("error")).message, /Дождитесь/);

  const host = await connect(owner); const joinedHost = await host.joined();
  assert.equal(joinedHost.you.userId, ids.owner); assert.equal(joinedHost.roster.length, 1);
  assert.equal(joinedHost.roster[0].moderator, true); assert.equal(joinedHost.roster[0].name, "Преподаватель");
  assert.ok(joinedHost.snapshot.document.objects); assert.equal(joinedHost.snapshot.seq, 0);

  const a = await connect(s1), b = await connect(s2), viewer = await connect(v1);
  const joinedA = await a.joined(), joinedB = await b.joined(), joinedV = await viewer.joined();
  assert.notEqual(joinedA.you.slot, joinedB.you.slot);
  assert.equal(joinedV.roster.find((member) => member.userId === ids.v1).boardRole, "viewer");
  assert.equal(joinedA.epoch, joinedHost.epoch);
  const roster = await host.next("roster", { match: (message) => message.members.length === 4 });
  assert.deepEqual(roster.members.map((member) => member.name).sort(), ["Преподаватель", "s1", "s2", "v1"].sort());

  // Все получают одну и ту же правку с одним seq.
  a.propose("op-add", add("body"));
  const receipts = await Promise.all([host, a, b, viewer].map((client) => client.next("committed")));
  for (const receipt of receipts) { assert.equal(receipt.seq, 1); assert.equal(receipt.opId, "op-add"); assert.equal(receipt.authorId, ids.s1); }
  // Повтор той же операции не даёт нового seq (потерянный ack).
  a.propose("op-add", add("body"));
  assert.equal((await a.next("committed")).seq, 1);
  assert.equal(host.messages.filter((message) => message.type === "committed").length, 0);

  // Два участника правят одно поле из одного состояния: обе правки применяются по порядку сервера, без отказов.
  a.propose("a-x", setX("body", 0, 4)); b.propose("b-x", setX("body", 0, 8));
  const order = [];
  for (let index = 0; index < 2; index++) order.push(await host.next("committed"));
  assert.deepEqual(order.map((item) => item.seq), [2, 3]);
  const second = order[1].patch[0].fields[0];
  assert.equal(second.before, order[0].patch[0].fields[0].after, "эффективная правка несёт реальное предыдущее значение");
  assert.equal(second.after, order[1].opId === "b-x" ? 8 : 4);
  await a.next("committed", { match: (m) => m.seq === 3 }); await b.next("committed", { match: (m) => m.seq === 3 });
  // Правка без эффекта подтверждается как noop и не расходует seq.
  b.propose("b-same", setX("body", 99, second.after));
  assert.equal((await b.next("noop")).opId, "b-same");

  // Удаление выигрывает у правки удалённого объекта; зритель не может менять доску.
  a.propose("a-del", [{ collection: "objects", id: "body", kind: "remove", value: { id: "body" } }]);
  assert.equal((await host.next("committed", { match: (m) => m.opId === "a-del" })).seq, 4);
  b.propose("b-late", setX("body", 8, 9));
  assert.equal((await b.next("noop", { match: (m) => m.opId === "b-late" })).opId, "b-late");
  viewer.propose("v-op", add("nope"));
  assert.match((await viewer.next("rejected")).message, /просмотра/);
  b.propose("bad", [{ collection: "objects", id: "x", kind: "update", fields: [{ path: ["__proto__", "x"], after: 1 }] }]);
  assert.match((await b.next("rejected")).message, /путь/);

  // Курсоры: пачка, последнее значение, свой слот известен клиентам.
  for (let step = 1; step <= 6; step++) a.send({ type: "eph", msg: { k: "cur", x: step, y: step, d: 0, s: 0 } });
  const batch = await host.next("eph");
  const mine = batch.items.filter(([slot]) => slot === joinedA.you.slot);
  assert.ok(mine.length >= 1 && mine.length <= 2, "кадры одного участника схлопываются в пачке");
  await sleep(150);
  const latest = [batch, ...host.messages.filter((m) => m.type === "eph")].flatMap((frame) => frame.items).filter(([slot]) => slot === joinedA.you.slot).at(-1)[1];
  assert.equal(latest.x, 6);
  viewer.send({ type: "eph", msg: { k: "ink", pts: [1, 2, 0.5], from: 0 } });
  await sleep(200);
  assert.ok(!host.messages.some((m) => m.type === "eph" && m.items.some(([, msg]) => msg.k === "ink")), "зритель не рисует чужим предпросмотром");

  // Отложенная запись: тишина ≥2 с и простой процессора, затем `durable`.
  a.propose("a-keep", add("kept", { x: 3 }));
  const committed = await host.next("committed", { match: (m) => m.opId === "a-keep" });
  const durable = await host.next("durable", { timeout: 15_000, match: (m) => m.seq >= committed.seq });
  assert.ok(durable.seq >= committed.seq);
  const stored = (await call(owner, "GET", path)).body;
  assert.ok(stored.document.objects.some((object) => object.id === "kept"));
  assert.ok(stored.revision > board.revision);
  // Во время сессии обычная запись документа заблокирована арендой.
  assert.equal((await call(owner, "PUT", path, { revision: stored.revision, document: stored.document })).status, 409);
  const { rows } = await pool.query("SELECT live_epoch::text AS epoch FROM boards WHERE id=$1", [board.id]);
  assert.equal(rows[0].epoch, joinedHost.epoch);
});

test("групповая доска: места, вытеснение вкладки, резюме с повтором, снимок и лимиты соединения", { skip }, async (t) => {
  const { owner, s1, s2, v1, connect, ids, call, path } = await setup(t, { env: { BOARD_GROUP_MAX_MEMBERS: "3", BOARD_GROUP_LIMITS: JSON.stringify({ ringOps: 3 }) } });
  const host = await connect(owner); const joined = await host.joined();
  const a = await connect(s1); await a.joined();
  const b = await connect(s2); await b.joined();
  // Комната полна (3 из 3).
  const full = await connect(v1); full.join(); assert.match((await full.next("error")).message, /заполнена/);

  // Ведущий уходит по обрыву, место ему сохраняется: зритель не занимает его.
  host.ws.terminate();
  await a.next("roster", { match: (message) => message.members.some((member) => member.userId === ids.owner && !member.online) });
  const stillFull = await connect(v1); stillFull.join(); assert.match((await stillFull.next("error")).message, /заполнена|зарезерв|оставлено/);
  const back = await connect(owner, { resume: { epoch: joined.epoch, seq: 0 } }); const resumed = await back.joined();
  assert.equal(resumed.you.slot, joined.you.slot, "слот сохраняется");
  assert.equal(resumed.replay, 0);

  // Вторая вкладка вытесняет первую.
  const second = await connect(s1); await second.joined();
  assert.equal(await a.closedWith(), 4003);
  assert.equal((await a.next("ended")).code, 4003);

  // Резюме с повтором: пропущенные правки приходят из кольцевого буфера.
  b.ws.terminate();
  await sleep(100);
  second.propose("r1", add("r1")); second.propose("r2", add("r2"));
  await back.next("committed", { match: (m) => m.seq === 2 });
  const resumeB = await connect(s2, { resume: { epoch: joined.epoch, seq: 0 } }); const replayJoin = await resumeB.joined();
  assert.equal(replayJoin.replay, 2); assert.equal(replayJoin.snapshot, undefined);
  assert.equal((await resumeB.next("committed")).seq, 1); assert.equal((await resumeB.next("committed")).seq, 2);

  // Буфер короче пропуска: клиент получает снимок целиком.
  resumeB.ws.terminate(); await sleep(100);
  for (const index of [3, 4, 5, 6]) second.propose(`r${index}`, add(`r${index}`));
  await back.next("committed", { match: (m) => m.seq === 6 });
  const late = await connect(s2, { resume: { epoch: joined.epoch, seq: 1 } }); const snap = await late.joined();
  assert.ok(snap.snapshot, "слишком старый seq → снимок");
  assert.equal(snap.snapshot.seq, 6); assert.equal(snap.snapshot.document.objects.filter((o) => /^r\d$/.test(o.id)).length, 6);
  assert.ok(snap.snapshot.receipts.includes("r6"));
  // Чужая эпоха (комната пересоздана) → тоже снимок.
  late.ws.terminate(); await sleep(100);
  const alien = await connect(s2, { resume: { epoch: "00000000-0000-0000-0000-000000000000", seq: 6 } });
  assert.ok((await alien.joined()).snapshot);

  // Нарушители протокола отключаются, не нагружая комнату.
  back.ws.terminate(); await sleep(50);
  const flooder = await connect(owner, { resume: { epoch: joined.epoch, seq: 6 } }); await flooder.joined();
  for (let index = 0; index < 60; index++) flooder.send({ type: "eph", msg: { k: "boom" } });
  assert.equal(await flooder.closedWith(), 4006);
  void call; void path;
});

test("групповая доска: сиротская сессия, пустая комната, простой и права по событиям", { skip }, async (t) => {
  const limits = { orphanMs: 2500, moderatorGraceMs: 600, emptyGraceMs: 1200, idleMs: 3000, idleWarnMs: 1500, resumeWindowMs: 5000 };
  const { owner, s1, s2, v1, connect, ids, call, path, pool, board, app } = await setup(t, { env: { BOARD_GROUP_LIMITS: JSON.stringify(limits) } });
  const state = async () => (await pool.query("SELECT live_epoch::text AS epoch, revision FROM boards WHERE id=$1", [board.id])).rows[0];

  // Идёт групповая сессия: парная на той же доске невозможна.
  const host = await connect(owner); const joined = await host.joined();
  const pair = await connect(s1, { mode: "pair" }); pair.join(); assert.match((await pair.next("error")).message, /другая сессия/);

  const a = await connect(s1); await a.joined();
  const b = await connect(s2); await b.joined();
  a.propose("keep", add("keep", { x: 7 })); await host.next("committed");

  // Доступ отозван: участник исключён по событию, аренда возвращена, сессия продолжается.
  await call(owner, "PUT", `${path}/access`, { userId: ids.s2, role: null });
  assert.equal((await b.next("ended", { timeout: 6000 })).code, 4005);
  assert.equal(await b.closedWith(), 4005);
  await host.next("roster", { match: (m) => !m.members.some((member) => member.userId === ids.s2) });
  assert.equal((await state()).epoch, joined.epoch, "аренда возвращена после смены прав");
  // Понижение до зрителя: остаётся в комнате, но не пишет.
  await call(owner, "PUT", `${path}/access`, { userId: ids.s1, role: "viewer" });
  await a.next("roster", { timeout: 6000, match: (m) => m.members.find((member) => member.userId === ids.s1)?.boardRole === "viewer" });
  a.propose("late", add("late")); assert.match((await a.next("rejected")).message, /просмотра/);
  a.messages.length = 0;
  await call(owner, "PUT", `${path}/access`, { userId: ids.s1, role: "editor" });
  await a.next("roster", { timeout: 6000, match: (m) => m.members.find((member) => member.userId === ids.s1)?.boardRole === "editor" });

  // «Только преподаватель редактирует».
  a.send({ type: "lock", locked: true }); await sleep(100);
  host.send({ type: "lock", locked: true }); assert.equal((await a.next("lock")).locked, true);
  a.propose("locked", add("locked")); assert.match((await a.next("rejected")).message, /только преподаватель/i);
  host.send({ type: "lock", locked: false }); assert.equal((await a.next("lock")).locked, false);

  // Ведущий вышел сам: у учеников баннер, через orphanMs сессия закрывается, документ сохранён, аренда снята.
  host.send({ type: "leave" });
  const banner = await a.next("state", { match: (m) => m.orphanUntil }); assert.ok(banner.orphanUntil > banner.serverNow);
  assert.equal((await a.next("ended", { timeout: 8000 })).code, 4002);
  await sleep(300);
  const afterOrphan = await state();
  assert.equal(afterOrphan.epoch, null);
  assert.ok((await call(owner, "GET", path)).body.document.objects.some((object) => object.id === "keep"), "правки сохранены при закрытии");

  // Новая сессия: простой — предупреждение, затем отключение без автоповтора.
  const host2 = await connect(owner); await host2.joined();
  const idle = await connect(v1, { idle: true }); await idle.joined();
  await idle.next("idle-warning", { timeout: 6000 });
  const ended = await idle.next("ended", { timeout: 6000 }); assert.equal(ended.code, 4001);
  assert.equal(await idle.closedWith(), 4001);
  // Пустая комната живёт emptyGraceMs, затем закрывается и освобождает доску.
  host2.send({ type: "leave" });
  await sleep(limits.emptyGraceMs + 1800);
  assert.equal((await state()).epoch, null);
  const stats = (await call(owner, "GET", "/api/boards/live/stats"));
  assert.equal(stats.status, 403);
  void app;
});

test("групповая доска: большой снимок сжимается, перезапуск сервера сохраняет документ, флаг отключает режим", { skip }, async (t) => {
  const { owner, s1, connect, call, path, pool, board, app } = await setup(t, { viewers: 0, students: 1 });
  const host = await connect(owner); const joined = await host.joined();
  const a = await connect(s1); await a.joined();
  const payload = "x".repeat(2000);
  for (let batch = 0; batch < 6; batch++) {
    host.propose(`bulk-${batch}`, Array.from({ length: 40 }, (_, index) => add(`o${batch}-${index}`, { note: payload })[0]));
    await host.next("committed", { match: (m) => m.opId === `bulk-${batch}` });
  }
  const late = await connect(s1); late.join();
  const head = await late.next("joined"); assert.equal(head.snapshotFrame, true);
  const frame = await late.next("binary");
  const { gunzipSync } = await import("node:zlib");
  const snapshot = JSON.parse(gunzipSync(frame.data).toString());
  assert.equal(snapshot.document.objects.length, 240); assert.equal(snapshot.seq, 6);
  assert.equal(await a.closedWith(), 4003, "первая вкладка вытеснена");

  // Мягкая остановка: правки в БД, участники получают «перезапуск».
  await app.close();
  assert.equal((await host.next("ended")).code, 4004);
  const row = (await pool.query("SELECT document, revision, live_epoch FROM boards WHERE id=$1", [board.id])).rows[0];
  assert.equal(row.document.objects.length, 240);
  assert.equal(row.live_epoch, null);
  void joined; void call; void path;
});

test("групповая доска: выключатель BOARD_GROUP_LIVE и статистика для автора", { skip }, async (t) => {
  const { owner, call, path } = await setup(t, { env: { BOARD_GROUP_LIVE: "false" }, students: 0, viewers: 0 });
  const response = await call(owner, "POST", `${path}/live-ticket`, { mode: "group" });
  assert.equal(response.status, 503);
  assert.equal((await call(owner, "POST", `${path}/live-ticket`)).status, 200, "парный режим не затронут");
});

test("групповая доска: статистика доступна автору", { skip }, async (t) => {
  const { owner, connect, call, pool, ids } = await setup(t, { students: 0, viewers: 0 });
  await pool.query("UPDATE users SET role='creator' WHERE id=$1", [ids.owner]);
  const host = await connect(owner); await host.joined();
  const stats = await call(owner, "GET", "/api/boards/live/stats");
  assert.equal(stats.status, 200);
  assert.equal(stats.body.group.rooms, 1); assert.equal(stats.body.group.connections, 1);
  assert.equal(stats.body.group.list[0].online, 1);
});
