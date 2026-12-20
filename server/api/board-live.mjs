import { randomUUID, randomBytes } from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import { requireBoard, validateBoardDocument } from "./boards.mjs";
import { ApiError, findSession } from "./service.mjs";
import { withTransaction } from "./db.mjs";
import { buildIceServers, createIceLimiter } from "./ice.mjs";
import { applyBoardPatch, equalValue } from "../../src/lib/boards/operations.ts";
import { liveEvents } from "./live-events.mjs";
import { TokenBucket, createDbScheduler, createKeyedLock, createLoadMonitor, createRecheckCoalescer, loadMemberAccess, refreshLeases } from "./board-room-core.mjs";
import { createGroupLive } from "./board-group.mjs";

class RejectedOperation extends Error {}

const LEASE_MS = 45_000;
const LEASE_REFRESH_MS = 15_000;
const RECHECK_MS = 30_000;
const RECHECK_COALESCE_MS = 1000;

/**
 * Signaling для сохранённых досок живёт на том же API, что и авторизация.
 * Права участников комнаты держатся в памяти: сообщения (сигналы, sync) базу не трогают. Права сверяются
 * при входе, по событиям доступа (`live-events`), раз в 30 с и, как последний рубеж, внутри транзакции сохранения.
 */
export function registerBoardLive(app, pool, config, authed) {
  const tickets = new Map();
  const rooms = new Map();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });
  const locks = createKeyedLock();
  const load = createLoadMonitor();
  const db = createDbScheduler({ concurrency: 2 });
  const ticketLimits = new Map();
  let stopped = false;
  /** Билет одноразовый и привязан к режиму: групповой билет не открывает парную сессию и наоборот. */
  function takeTicket(ticket, mode) {
    const entry = tickets.get(ticket);
    tickets.delete(ticket);
    if (!entry || entry.expires < Date.now() || entry.mode !== mode) return null;
    return entry;
  }
  const group = createGroupLive({ app, pool, config, db, locks, load, takeTicket });
  const send = (ws, value) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(value)); };
  const snapshot = (room) => ({ document: room.document, revision: room.revision, seq: room.seq, receipts: [...room.receipts.keys()] });

  app.post("/api/boards/:id/live-ticket", authed, async (request) => {
    const mode = request.body?.mode === "group" ? "group" : "pair";
    if (mode === "group" && !config.groupLive.enabled) throw new ApiError(503, "Групповые доски временно отключены");
    const board = await requireBoard(pool, request.userId, request.params.id);
    if (board.assignment_item_id) throw new ApiError(403, "Совместная работа на доске домашней работы недоступна");
    // Ограничение по аккаунту (а не по адресу: в классе у учеников один внешний IP).
    const now = Date.now();
    let bucket = ticketLimits.get(request.userId);
    if (!bucket) ticketLimits.set(request.userId, bucket = new TokenBucket(0.5, 20, now));
    if (!bucket.take(1, now)) throw new ApiError(429, "Слишком частые подключения. Подождите минуту.");
    if (ticketLimits.size > 5000) for (const [key, item] of ticketLimits) if (now - item.at > 300_000) ticketLimits.delete(key);
    for (const [key, item] of tickets) if (item.expires < now) tickets.delete(key);
    if (tickets.size > 2000) throw new ApiError(429, "Попробуйте подключиться позднее");
    const ticket = randomBytes(32).toString("hex");
    tickets.set(ticket, { userId: request.userId, token: request.sessionToken, boardId: request.params.id, expires: now + 30_000, mode });
    return { ticket, iceServers: buildIceServers(config.ice, request.userId) };
  });

  /** Состояние групповых досок для автора и администратора: нагрузка, комнаты, очередь записи. */
  app.get("/api/boards/live/stats", authed, async (request) => {
    const { rows } = await pool.query("SELECT role FROM users WHERE id=$1", [request.userId]);
    if (!["creator", "admin"].includes(rows[0]?.role)) throw new ApiError(403, "Доступно автору и администратору");
    return { pair: { rooms: rooms.size }, group: group.stats() };
  });

  // Временные комнаты (`/canvas/?room=…`) работают без входа, поэтому выдача открыта, но с лимитом по адресу.
  const allowIce = createIceLimiter();
  app.get("/api/rtc/ice", async (request) => {
    if (!allowIce(request.ip)) throw new ApiError(429, "Слишком много запросов. Подождите минуту.");
    return { iceServers: buildIceServers(config.ice, "room") };
  });

  async function closeRoom(room, reason) {
    if (rooms.get(room.id) !== room) return;
    rooms.delete(room.id);
    app.log.info({ board: room.id, epoch: room.epoch, clients: room.clients.size, reason }, "board live room closed");
    for (const client of room.clients) { send(client, { type: "ended", message: reason }); client.close(); }
    await pool.query("UPDATE boards SET live_epoch=NULL,live_until=NULL WHERE id=$1 AND live_epoch=$2", [room.id, room.epoch]);
  }

  /** Авторитетная проверка (вход и транзакция сохранения): аренда, права координатора и всех участников — тремя запросами. */
  async function verifyRoom(room, client = pool, lock = false) {
    const board = await requireBoard(client, room.host.userId, room.id, "write", lock);
    if (board.live_epoch !== room.epoch || new Date(board.live_until) <= new Date()) throw new ApiError(409, "Совместная сессия завершена или права изменились");
    const access = await loadMemberAccess(client, room.id, [...room.clients]);
    for (const peer of room.clients) {
      const current = access.get(peer.userId);
      if (!current?.valid) throw new ApiError(401, "Один из участников вышел из аккаунта или потерял доступ");
      if (current.boardRole !== peer.boardRole) throw new ApiError(403, "Права участников изменились. Подключитесь заново.");
    }
    return board;
  }

  /** Фоновая сверка: без аренды (её продлевает пакетный запрос). Закрывает комнату, если права изменились. */
  function recheckRoom(room) {
    return locks.run(room.id, async () => {
      if (rooms.get(room.id) !== room) return;
      const access = await loadMemberAccess(pool, room.id, [...room.clients]);
      const broken = access.gone || [...room.clients].some((peer) => {
        const current = access.get(peer.userId);
        return !current?.valid || current.boardRole !== peer.boardRole;
      }) || (room.host.boardRole === "viewer");
      if (broken || (access.epoch && access.epoch !== room.epoch) || !access.epoch) await closeRoom(room, "Сессия остановлена: доступ или аккаунт изменился");
    }).catch((error) => app.log.warn(error, "board live recheck"));
  }

  async function join(ws, ticket) {
    const entry = takeTicket(ticket, "pair");
    if (!entry || await findSession(pool, entry.token) !== entry.userId) throw new ApiError(401, "Приглашение подключения устарело");
    const board = await requireBoard(pool, entry.userId, entry.boardId);
    let room = rooms.get(board.id);
    if (room) {
      await verifyRoom(room);
      if (room.clients.size >= 2) throw new ApiError(409, "К доске уже подключены два участника");
      if ([...room.clients].some((peer) => peer.userId === entry.userId)) throw new ApiError(409, "Ваш аккаунт уже подключён в другой вкладке");
    } else {
      if (board.role === "viewer") throw new ApiError(403, "Дождитесь, пока владелец или редактор начнёт совместную работу");
      const epoch = randomUUID();
      const current = await withTransaction(pool, async (client) => {
        const fresh = await requireBoard(client, entry.userId, board.id, "write", true);
        validateBoardDocument(fresh.document);
        if (fresh.live_epoch && new Date(fresh.live_until) > new Date()) throw new ApiError(409, "Доску обслуживает другая сессия. Повторите подключение через минуту.");
        await client.query("UPDATE boards SET live_epoch=$2,live_until=now()+interval '45 seconds' WHERE id=$1", [board.id, epoch]);
        return fresh;
      });
      room = { id: board.id, epoch, host: ws, clients: new Set(), document: current.document, revision: current.revision, seq: 0, receipts: new Map(), receiptBytes: 0 };
      rooms.set(board.id, room);
    }
    Object.assign(ws, { userId: entry.userId, token: entry.token, boardRole: board.role, room });
    room.clients.add(ws);
    send(ws, { type: "joined", epoch: room.epoch, host: room.host === ws, role: board.role, userId: ws.userId, ...snapshot(room) });
    if (room.clients.size === 2) for (const peer of room.clients) {
      const other = [...room.clients].find((item) => item !== peer);
      send(peer, { type: "ready", host: peer === room.host, peer: { userId: other.userId, role: other.boardRole } });
    }
  }

  async function commit(ws, message) {
    const room = ws.room;
    if (room.host !== ws || typeof message.opId !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(message.opId)) throw new ApiError(403, "Сохранение доступно координатору");
    const author = [...room.clients].find((peer) => peer.userId === message.authorId);
    if (!author || author.boardRole === "viewer") throw new ApiError(403, "Участнику недоступно редактирование");
    await verifyRoom(room);
    const known = room.receipts.get(message.opId);
    if (known) {
      if (known.authorId !== message.authorId || !equalValue(known.patch, message.patch)) throw new ApiError(400, "Идентификатор операции уже использован");
      send(ws, known); return;
    }
    const operationBytes = Buffer.byteLength(JSON.stringify(message.patch));
    if (room.receipts.size >= 10000 || room.receiptBytes + operationBytes > 16 * 1024 * 1024) throw new ApiError(409, "Достигнут предел сессии. Сохраните копии и начните новую сессию.");
    let updated;
    try {
      updated = await withTransaction(pool, async (client) => {
        const board = await verifyRoom(room, client, true);
        if (board.revision !== room.revision) throw new ApiError(409, "Версия доски изменилась");
        let document;
        try { document = applyBoardPatch(board.document, message.patch); validateBoardDocument(document); }
        catch (error) { throw new RejectedOperation(error.message); }
        const { rows } = await client.query("UPDATE boards SET document=$2::jsonb, revision=revision+1,updated_at=now(),live_until=now()+interval '45 seconds' WHERE id=$1 RETURNING revision", [room.id, JSON.stringify(document)]);
        return { document, revision: rows[0].revision };
      });
    } catch (error) {
      // Ошибка прав/аренды завершает сессию; конфликт поля оставляет её рабочей.
      if (!(error instanceof RejectedOperation)) throw error;
      send(ws, { type: "rejected", opId: message.opId, message: error.message, ...snapshot(room) });
      return;
    }
    room.document = updated.document; room.revision = updated.revision; room.seq++;
    const receipt = { type: "committed", opId: message.opId, authorId: message.authorId, patch: message.patch, revision: room.revision, seq: room.seq };
    room.receipts.set(message.opId, receipt);
    room.receiptBytes += operationBytes;
    send(ws, receipt);
  }

  function upgrade(request, socket, head) {
    if (new URL(request.url, "http://localhost").pathname !== "/api/boards/live") return;
    const origin = request.headers.origin;
    if (origin && !config.allowedOrigins.includes(origin)) { socket.destroy(); return; }
    const target = new URL(request.url, "http://localhost").searchParams.get("mode") === "group" ? group.wss : wss;
    target.handleUpgrade(request, socket, head, (ws) => target.emit("connection", ws));
  }
  app.server.on("upgrade", upgrade);
  async function handle(ws, message) {
    const room = ws.room;
    if (rooms.get(room.id) !== room) throw new ApiError(409, "Сессия завершена");
    switch (message.type) {
      case "signal": for (const peer of room.clients) if (peer !== ws) send(peer, { type: "signal", data: message.data }); break;
      case "sync": send(ws, { type: "snapshot", ...snapshot(room) }); break;
      case "commit": await locks.run(room.id, async () => { if (rooms.get(room.id) === room) await commit(ws, message); }); break;
      case "drop-peer": if (room.host === ws) for (const peer of room.clients) if (peer !== ws) peer.close(); break;
      case "leave": ws.close(); break;
    }
  }

  wss.on("connection", (ws) => {
    ws.lastPong = Date.now(); ws.lastPing = 0;
    ws.on("pong", () => { ws.lastPong = Date.now(); });
    let count = 0, windowAt = Date.now();
    const timeout = setTimeout(() => { if (!ws.room) ws.close(); }, 10_000);
    timeout.unref();
    // Сообщения одного сокета обрабатываются по порядку; чужие сокеты друг друга не ждут.
    let chain = Promise.resolve();
    ws.on("message", (raw) => {
      if (Date.now() - windowAt > 10000) { count = 0; windowAt = Date.now(); }
      if (++count > 200) { ws.close(); return; }
      chain = chain.then(async () => {
        if (ws.readyState !== WebSocket.OPEN) return;
        try {
          const message = JSON.parse(raw.toString());
          if (!ws.room) {
            if (message.type !== "join") throw new ApiError(401, "Нужно подключиться");
            await locks.run(tickets.get(message.ticket)?.boardId ?? "join", () => join(ws, message.ticket));
            clearTimeout(timeout); return;
          }
          await handle(ws, message);
        } catch (error) {
          if (!(error instanceof ApiError)) app.log.warn(error, "board live message");
          send(ws, { type: "error", message: error instanceof ApiError ? error.message : "Не удалось обработать сообщение" });
          if (ws.room) await closeRoom(ws.room, "Сессия остановлена. Сохраните локальные копии и подключитесь заново.");
          else ws.close();
        }
      });
    });
    ws.on("error", () => ws.close());
    ws.on("close", (code) => {
      clearTimeout(timeout);
      const room = ws.room;
      if (!room || rooms.get(room.id) !== room) return;
      app.log.info({ board: room.id, epoch: room.epoch, host: room.host === ws, code }, "board live socket closed");
      if (room.host === ws) void closeRoom(room, "Координатор отключился. Подтверждённые изменения сохранены; неподтверждённые остаются в локальной копии.");
      else { room.clients.delete(ws); send(room.host, { type: "peer-left" }); }
    });
  });

  // Пинги и снятие «мёртвых» сокетов дёшевы и не трогают базу.
  const pingTimer = setInterval(() => {
    if (stopped) return;
    for (const ws of [...wss.clients, ...group.sockets()]) {
      if (Date.now() - ws.lastPong > 30000) ws.terminate();
      else if (Date.now() - ws.lastPing > 10000) { ws.lastPing = Date.now(); ws.ping(); }
    }
  }, 2000);
  pingTimer.unref();

  // Одна пакетная заявка продлевает аренды всех комнат; потерянная аренда закрывает комнату.
  const leaseTimer = setInterval(async () => {
    const groupItems = group.leaseItems();
    if (stopped || (!rooms.size && !groupItems.length)) return;
    try {
      const items = [...[...rooms.values()].map((room) => ({ id: room.id, epoch: room.epoch })), ...groupItems];
      const alive = await refreshLeases(pool, items, LEASE_MS);
      for (const room of [...rooms.values()]) if (!alive.has(room.id)) await closeRoom(room, "Сессия остановлена: доступ или аккаунт изменился");
      for (const item of groupItems) if (!alive.has(item.id)) group.leaseLost(item.id);
    } catch (error) { app.log.warn(error, "board live lease"); }
  }, LEASE_REFRESH_MS);
  leaseTimer.unref();

  const recheck = createRecheckCoalescer((ids) => {
    for (const room of [...rooms.values()]) if (!ids || ids.has(room.id)) void recheckRoom(room);
    group.recheck(ids);
  }, RECHECK_COALESCE_MS);
  const onBoard = (id) => recheck.add(id);
  const onWide = () => recheck.add(null);
  liveEvents.on("board", onBoard); liveEvents.on("user", onWide); liveEvents.on("group", onWide);
  const recheckTimer = setInterval(() => { if (!stopped) recheck.add(null); }, RECHECK_MS);
  recheckTimer.unref();

  app.addHook("preClose", async () => {
    stopped = true;
    clearInterval(pingTimer); clearInterval(leaseTimer); clearInterval(recheckTimer); recheck.stop(); load.stop();
    liveEvents.off("board", onBoard); liveEvents.off("user", onWide); liveEvents.off("group", onWide);
    app.server.off("upgrade", upgrade);
    await group.shutdown().catch((error) => app.log.warn(error, "board group shutdown"));
    for (const room of [...rooms.values()]) await locks.run(room.id, () => closeRoom(room, "Сервер завершает работу")).catch(() => {});
    for (const client of wss.clients) client.terminate();
    wss.close();
  });
}
