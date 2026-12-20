/**
 * Нагрузочная проверка групповых досок: комнаты × участники с реалистичным трафиком.
 *
 *   TEST_DATABASE_URL=postgres://localhost/physics_test npm run load:board-group -- --rooms 6 --members 8 --seconds 30
 *
 * ВНИМАНИЕ: схема тестовой базы пересоздаётся (как в интеграционных тестах), имя базы должно оканчиваться на `_test`.
 * Поднимает API в этом же процессе, поэтому цифры загрузки процессора — верхняя оценка для одного ядра:
 * клиенты и сервер делят один цикл событий. Профиль клиента (на участника в секунду):
 *   курсор 15 Hz, предпросмотр штриха 15 Hz у «рисующего» (1 из 4), правка сцены 1.5 раза в секунду у «рисующих».
 */
import { WebSocket } from "ws";
import { createHarness, skipIntegration } from "../server/api/test-harness.mjs";

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, item, index, all) => (item.startsWith("--") ? [...pairs, [item.slice(2), all[index + 1]]] : pairs), []));
const rooms = Number(args.rooms ?? 6), members = Number(args.members ?? 8), seconds = Number(args.seconds ?? 20);
if (skipIntegration) { console.error(`Нагрузочный тест не запущен: ${skipIntegration}`); process.exit(2); }

const cleanups = [];
const harness = await createHarness({ after: (fn) => cleanups.push(fn) }, { BOARD_GROUP_MAX_ROOMS: String(rooms), BOARD_GROUP_MAX_CONNECTIONS: String(rooms * members + 4) });
const { call, login, app, pool } = harness;
const address = await app.listen({ host: "127.0.0.1", port: 0 });
const wsBase = address.replace("http:", "ws:");

const percentile = (values, p) => values.length ? [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * p))] : 0;
const stats = { sent: 0, received: 0, bytesIn: 0, commits: [], eph: 0, rejected: 0, errors: 0, closed: 0 };
let statsAuth = null;

async function startClient(auth, boardPath, drawer, index) {
  const { ticket } = (await call(auth, "POST", `${boardPath}/live-ticket`, { mode: "group" })).body;
  const ws = new WebSocket(`${wsBase}/api/boards/live?mode=group`);
  const sentAt = new Map();
  let counter = 0, userId = null, timers = [];
  ws.on("message", (raw, binary) => {
    stats.received++; stats.bytesIn += raw.length;
    if (binary) return;
    const message = JSON.parse(raw.toString());
    if (message.type === "joined") userId = message.you.userId;
    else if (message.type === "committed" && message.authorId === userId && sentAt.has(message.opId)) { stats.commits.push(performance.now() - sentAt.get(message.opId)); sentAt.delete(message.opId); }
    else if (message.type === "eph") stats.eph++;
    else if (message.type === "rejected") stats.rejected++;
    else if (message.type === "error") stats.errors++;
  });
  ws.on("close", () => { stats.closed++; timers.forEach(clearInterval); });
  await new Promise((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });
  ws.send(JSON.stringify({ type: "join", ticket }));
  const send = (value) => { if (ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify(value)); stats.sent++; } };
  const start = () => {
    let x = 0;
    timers.push(setInterval(() => send({ type: "eph", msg: { k: "cur", x: (x += 3) % 900, y: 200 + (index * 17) % 300, d: drawer ? 1 : 0, s: 0 } }), 66));
    timers.push(setInterval(() => send({ type: "hb", active: true }), 15000));
    if (drawer) {
      let stroke = 0;
      timers.push(setInterval(() => send({ type: "eph", msg: { k: "ink", pts: [x % 900, 120, 0.5, (x + 2) % 900, 122, 0.5, (x + 4) % 900, 124, 0.5], from: stroke++ * 9 % 2400 } }), 66));
      timers.push(setInterval(() => {
        const opId = `${userId?.slice(0, 8)}-${counter++}`;
        sentAt.set(opId, performance.now());
        const id = `o-${index}-${counter % 40}`;
        send({ type: "propose", opId, patch: [{ collection: "objects", id, kind: counter < 40 ? "add" : "update", ...(counter < 40 ? { value: { id, kind: "block", color: "#ffffff", x: counter, y: 0 } } : { fields: [{ path: ["x"], before: 0, after: counter }] }) }] });
      }, 650));
    }
  };
  return { start, close: () => { timers.forEach(clearInterval); ws.terminate(); } };
}

console.log(`Подготовка: ${rooms} комнат × ${members} участников…`);
const clients = [];
for (let room = 0; room < rooms; room++) {
  const owner = await login("telegram", 50_000 + room * 100, `Преподаватель ${room + 1}`);
  if (room === 0) { statsAuth = owner; await pool.query("UPDATE users SET role='creator' WHERE display_name=$1", ["Преподаватель 1"]); }
  const board = (await call(owner, "POST", "/api/boards", { title: `Нагрузка ${room + 1}` })).body;
  const path = `/api/boards/${board.id}`;
  const students = [];
  for (let index = 1; index < members; index++) {
    const auth = await login("telegram", 50_000 + room * 100 + index, `Ученик ${room + 1}-${index}`);
    const id = (await call(auth, "GET", "/api/me")).body.id;
    await call(owner, "PUT", `${path}/access`, { userId: id, role: "editor" });
    students.push(auth);
  }
  clients.push(await startClient(owner, path, true, room * members));
  await new Promise((resolve) => setTimeout(resolve, 150));
  for (const [index, auth] of students.entries()) clients.push(await startClient(auth, path, index % 4 === 0, room * members + index + 1));
}
await new Promise((resolve) => setTimeout(resolve, 500));
console.log("Старт трафика…");
const rssStart = process.memoryUsage().rss;
for (const client of clients) client.start();
const samples = [];
const sampler = setInterval(async () => {
  const response = await call(statsAuth, "GET", "/api/boards/live/stats");
  if (response.status === 200) samples.push({ elu: response.body.group.load.elu, p99: response.body.group.load.p99Ms, rooms: response.body.group.rooms, conns: response.body.group.connections, queue: response.body.group.scheduler.queued, waiting: response.body.group.pool.waiting, rss: process.memoryUsage().rss });
}, 1000);
await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
clearInterval(sampler);
const final = (await call(statsAuth, "GET", "/api/boards/live/stats")).body.group;
const closedBefore = stats.closed;
for (const client of clients) client.close();

const avg = (values) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
console.log("\nИтоги");
console.log(`  Участников подключено: ${final.connections} из ${rooms * members}; комнат: ${final.rooms}; закрытых сокетов: ${closedBefore}; ошибок: ${stats.errors}; отказов: ${stats.rejected}`);
console.log(`  Входящих сообщений сервера (от клиентов): ${stats.sent} (${Math.round(stats.sent / seconds)}/с); исходящих кадров к клиентам: ${stats.received} (${Math.round(stats.received / seconds)}/с, ${(stats.bytesIn / 1024 / seconds).toFixed(0)} КБ/с)`);
console.log(`  Пачек эфемерных данных: ${stats.eph} (${(stats.eph / seconds / (rooms * members)).toFixed(1)} в секунду на участника)`);
console.log(`  Задержка правки до подтверждения: p50 ${percentile(stats.commits, 0.5).toFixed(1)} мс, p95 ${percentile(stats.commits, 0.95).toFixed(1)} мс, p99 ${percentile(stats.commits, 0.99).toFixed(1)} мс (n=${stats.commits.length})`);
console.log(`  Цикл событий (клиенты+сервер в одном процессе): занятость среднее ${avg(samples.map((s) => s.elu)).toFixed(2)}, макс ${Math.max(0, ...samples.map((s) => s.elu)).toFixed(2)}; задержка p99 макс ${Math.max(0, ...samples.map((s) => s.p99)).toFixed(0)} мс`);
console.log(`  Очередь записи в БД: макс ${Math.max(0, ...samples.map((s) => s.queue))}; ожидание пула: макс ${Math.max(0, ...samples.map((s) => s.waiting))}`);
console.log(`  Память: RSS ${(rssStart / 1048576).toFixed(0)} → ${(Math.max(...samples.map((s) => s.rss), rssStart) / 1048576).toFixed(0)} МБ`);
console.log(`  Комнаты: ${final.list.map((room) => `${room.online} онл., seq ${room.seq}, ${(room.docBytes / 1024).toFixed(0)} КБ${room.dirty ? ", грязная" : ""}`).join(" | ")}`);

const problems = [];
if (percentile(stats.commits, 0.95) > 250) problems.push("p95 подтверждения правки выше 250 мс");
if (stats.errors || closedBefore > 0) problems.push("были ошибки или неожиданные закрытия сокетов");
if (final.connections < rooms * members) problems.push("не все участники подключены");
console.log(problems.length ? `\nПРОБЛЕМЫ: ${problems.join("; ")}` : "\nПорог пройден.");

for (const cleanup of cleanups.reverse()) await cleanup();
process.exit(problems.length ? 1 : 0);
