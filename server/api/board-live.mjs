import { randomUUID, randomBytes } from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import { requireBoard, validateBoardDocument } from "./boards.mjs";
import { ApiError, findSession } from "./service.mjs";
import { withTransaction } from "./db.mjs";
import { buildIceServers, createIceLimiter } from "./ice.mjs";
import { applyBoardPatch, equalValue } from "../../src/lib/boards/operations.ts";

class RejectedOperation extends Error {}

/** Signaling для сохранённых досок живёт на том же API, что и авторизация. */
export function registerBoardLive(app, pool, config, authed) {
  const tickets = new Map();
  const rooms = new Map();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });
  let queue = Promise.resolve();
  let stopped = false;
  const enqueue = (work) => { queue = queue.then(work).catch((error) => app.log.warn(error, "board live")); return queue; };
  const send = (ws, value) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(value)); };
  const snapshot = (room) => ({ document: room.document, revision: room.revision, seq: room.seq, receipts: [...room.receipts.keys()] });

  app.post("/api/boards/:id/live-ticket", authed, async (request) => {
    const board = await requireBoard(pool, request.userId, request.params.id);
    if (board.assignment_item_id) throw new ApiError(403, "Совместная работа на доске домашней работы недоступна");
    const now = Date.now();
    for (const [key, item] of tickets) if (item.expires < now) tickets.delete(key);
    if (tickets.size > 2000) throw new ApiError(429, "Попробуйте подключиться позднее");
    const ticket = randomBytes(32).toString("hex");
    tickets.set(ticket, { userId: request.userId, token: request.sessionToken, boardId: request.params.id, expires: now + 30_000 });
    return { ticket, iceServers: buildIceServers(config.ice, request.userId) };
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

  async function verifyRoom(room, client = pool, lock = false) {
    const board = await requireBoard(client, room.host.userId, room.id, "write", lock);
    if (board.live_epoch !== room.epoch || new Date(board.live_until) <= new Date()) throw new ApiError(409, "Совместная сессия завершена или права изменились");
    for (const peer of room.clients) {
      if (await findSession(client, peer.token) !== peer.userId) throw new ApiError(401, "Один из участников вышел из аккаунта");
      const access = await requireBoard(client, peer.userId, room.id);
      if (access.role !== peer.boardRole) throw new ApiError(403, "Права участников изменились. Подключитесь заново.");
    }
    return board;
  }

  async function join(ws, ticket) {
    const entry = tickets.get(ticket);
    tickets.delete(ticket);
    if (!entry || entry.expires < Date.now() || await findSession(pool, entry.token) !== entry.userId) throw new ApiError(401, "Приглашение подключения устарело");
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
    wss.handleUpgrade(request, socket, head, (ws) => wss.emit("connection", ws));
  }
  app.server.on("upgrade", upgrade);
  wss.on("connection", (ws) => {
    ws.lastPong = Date.now(); ws.lastPing = 0;
    ws.on("pong", () => { ws.lastPong = Date.now(); });
    let count = 0, windowAt = Date.now();
    const timeout = setTimeout(() => { if (!ws.room) ws.close(); }, 10_000);
    timeout.unref();
    ws.on("message", (raw) => {
      if (Date.now() - windowAt > 10000) { count = 0; windowAt = Date.now(); }
      if (++count > 200) { ws.close(); return; }
      void enqueue(async () => {
        if (ws.readyState !== WebSocket.OPEN) return;
        try {
          const message = JSON.parse(raw.toString());
          if (!ws.room) { if (message.type !== "join") throw new ApiError(401, "Нужно подключиться"); await join(ws, message.ticket); clearTimeout(timeout); return; }
          const room = ws.room;
          if (rooms.get(room.id) !== room) throw new ApiError(409, "Сессия завершена");
          await verifyRoom(room);
          if (message.type === "signal") for (const peer of room.clients) if (peer !== ws) send(peer, { type: "signal", data: message.data });
          if (message.type === "commit") await commit(ws, message);
          if (message.type === "sync") send(ws, { type: "snapshot", ...snapshot(room) });
          if (message.type === "drop-peer" && room.host === ws) for (const peer of room.clients) if (peer !== ws) peer.close();
          if (message.type === "leave") ws.close();
        } catch (error) {
          send(ws, { type: "error", message: error instanceof ApiError ? error.message : "Не удалось обработать сообщение" });
          if (ws.room) await closeRoom(ws.room, "Сессия остановлена. Сохраните локальные копии и подключитесь заново.");
          else ws.close();
        }
      });
    });
    ws.on("error", () => ws.close());
    ws.on("close", (code) => { clearTimeout(timeout); void enqueue(async () => {
      const room = ws.room;
      if (!room || rooms.get(room.id) !== room) return;
      app.log.info({ board: room.id, epoch: room.epoch, host: room.host === ws, code }, "board live socket closed");
      if (room.host === ws) await closeRoom(room, "Координатор отключился. Подтверждённые изменения сохранены; неподтверждённые остаются в локальной копии.");
      else { room.clients.delete(ws); send(room.host, { type: "peer-left" }); }
    }); });
  });

  const timer = setInterval(() => void enqueue(async () => {
    if (stopped) return;
    for (const ws of wss.clients) {
      if (Date.now() - ws.lastPong > 30000) ws.terminate();
      else if (Date.now() - ws.lastPing > 10000) { ws.lastPing = Date.now(); ws.ping(); }
    }
    for (const room of rooms.values()) {
      try {
        await verifyRoom(room);
        await pool.query("UPDATE boards SET live_until=now()+interval '45 seconds' WHERE id=$1 AND live_epoch=$2 AND live_until>now()", [room.id, room.epoch]);
      } catch { await closeRoom(room, "Сессия остановлена: доступ или аккаунт изменился"); }
    }
  }), 2000);
  timer.unref();
  app.addHook("preClose", async () => {
    stopped = true; clearInterval(timer); app.server.off("upgrade", upgrade);
    await enqueue(async () => { for (const room of [...rooms.values()]) await closeRoom(room, "Сервер завершает работу"); });
    for (const client of wss.clients) client.terminate();
    wss.close();
  });
}
