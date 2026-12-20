import { randomUUID } from "node:crypto";
import { gzip } from "node:zlib";
import { promisify } from "node:util";
import { WebSocket, WebSocketServer } from "ws";
import { ApiError } from "./service.mjs";
import { validateBoardDocument } from "./boards.mjs";
import { withTransaction } from "./db.mjs";
import { applyBoardPatchInPlace, checkPatchShape, indexBoard } from "../../src/lib/boards/operations.ts";
import { CLOSE_CODES, GROUP_LIMITS, parseClientMessage } from "../../src/lib/boards/group-protocol.ts";
import { FLUSH, TokenBucket, loadMemberAccess, planFlush } from "./board-room-core.mjs";

const gzipAsync = promisify(gzip);
const SNAPSHOT_GZIP_BYTES = 256 * 1024;
const MAX_DOC_BYTES = 4 * 1024 * 1024;
const MAX_OBJECTS = 500;
const SLOT_COUNT = 16;
const SLOW_CLIENT_BYTES = 8 * 1024 * 1024;
const DROP_EPHEMERAL_BYTES = 64 * 1024;
const STRIKE_LIMIT = 150;

class LeaseLost extends Error {}

/**
 * Групповая сессия доски (до 8 человек). Сервер — единственный источник порядка:
 * каждый клиент отправляет правку сюда, сервер присваивает `seq`, применяет её по полям (последний писатель выигрывает)
 * и рассылает фактически применённую правку. Документ живёт в памяти комнаты и пишется в БД отложенно
 * (см. `planFlush`): пока комната активна, ни одно сообщение не обращается к базе.
 *
 * Эфемерные данные (курсоры, предпросмотр штриха, поле ввода, речь) не хранятся: копятся и рассылаются
 * пачкой не чаще ~15 раз в секунду, при медленном получателе отбрасываются.
 */
export function createGroupLive({ app, pool, config, db, locks, load, takeTicket }) {
  const settings = config.groupLive;
  const limits = { ...GROUP_LIMITS, ...settings.limits, maxMembers: settings.maxMembers ?? GROUP_LIMITS.maxMembers };
  const wss = new WebSocketServer({ noServer: true, maxPayload: limits.opBytes + 8 * 1024 });
  const rooms = new Map();
  const closing = new Map();
  let stopped = false;
  let ephTimer = null;
  let ephDelay = limits.cursorTickMs;
  let tickTimer = null;

  /* ---------- Отправка ---------- */

  const rawSend = (ws, frame) => { if (ws.readyState === WebSocket.OPEN) ws.send(frame); };
  const sendTo = (member, value) => { if (member.ws) rawSend(member.ws, typeof value === "string" ? value : JSON.stringify(value)); };
  /** Упорядоченные кадры нельзя терять: медленного получателя отключаем, он вернётся через резюме. */
  function deliver(member, frame, seq) {
    const ws = member.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (!member.ready) { member.backlog.push([frame, seq]); return; }
    if (ws.bufferedAmount > SLOW_CLIENT_BYTES) { ws.terminate(); return; }
    ws.send(frame);
  }
  /** `seq` указывается только у подтверждённых правок: он нужен, чтобы не повторять то, что уже вошло в снимок. */
  function broadcast(room, value, seq = null) {
    const frame = typeof value === "string" ? value : JSON.stringify(value);
    for (const member of room.members.values()) if (member.ws) deliver(member, frame, seq);
  }
  const broadcastNow = (room, value) => { const frame = JSON.stringify(value); for (const member of room.members.values()) if (member.ws && member.ready) rawSend(member.ws, frame); };

  const present = (member) => ({
    slot: member.slot, userId: member.userId, name: member.name, role: member.role, boardRole: member.boardRole,
    moderator: member.moderator, avatar: member.avatar ?? {}, voice: member.voice, online: Boolean(member.ws),
  });
  const roster = (room) => [...room.members.values()].map(present);
  const onlineMembers = (room) => [...room.members.values()].filter((member) => member.ws);
  const roomState = (room, now = Date.now()) => ({
    type: "state", serverNow: now, locked: room.locked, orphanUntil: room.orphan?.until ?? null, orphanGraceUntil: room.orphan?.graceUntil ?? null,
    endsAt: room.startedAt + limits.maxSessionMs,
  });
  const markRoster = (room) => { room.rosterDirty = true; ensureEphTimer(); };

  /* ---------- Снимок документа ---------- */

  function snapshotOf(room) {
    return { document: room.doc, revision: room.revision, seq: room.seq, durable: room.durableSeq, receipts: [...room.opIds.keys()] };
  }
  /** Сериализация и сжатие кэшируются по `seq`: массовое переподключение не пересчитывает документ заново. */
  function snapshotFrame(room) {
    if (room.snapshotCache?.seq === room.seq) return room.snapshotCache.promise;
    const json = JSON.stringify(snapshotOf(room));
    const promise = json.length > SNAPSHOT_GZIP_BYTES
      ? gzipAsync(json).then((binary) => ({ binary }))
      : Promise.resolve({ json });
    room.snapshotCache = { seq: room.seq, promise };
    return promise;
  }

  /** Отправляет `joined` и ждёт, пока кадр уйдёт; правки, пришедшие за это время, ставятся в очередь участника. */
  async function sendJoined(room, member, resume) {
    const base = {
      type: "joined", epoch: room.epoch, you: { slot: member.slot, userId: member.userId }, roster: roster(room),
      limits: { maxMembers: limits.maxMembers }, state: roomState(room),
    };
    member.ready = false; member.backlog = [];
    const ring = room.ring;
    const canReplay = resume && resume.epoch === room.epoch && resume.seq <= room.seq && (resume.seq === room.seq || (ring.length && ring[0].seq <= resume.seq + 1));
    if (canReplay) {
      const replay = ring.filter((entry) => entry.seq > resume.seq).map((entry) => entry.frame);
      sendTo(member, `${JSON.stringify({ ...base, replay: replay.length, seq: room.seq, durable: room.durableSeq })}`);
      for (const frame of replay) sendTo(member, frame);
      markReady(member, resume.seq);
      return;
    }
    const seq = room.seq;
    const snapshot = await snapshotFrame(room);
    if (!member.ws) return;
    const head = JSON.stringify({ ...base, seq }).slice(0, -1);
    if (snapshot.binary) {
      rawSend(member.ws, `${head},"snapshotFrame":true}`);
      rawSend(member.ws, snapshot.binary);
    } else rawSend(member.ws, `${head},"snapshot":${snapshot.json}}`);
    markReady(member, seq);
  }
  function markReady(member, fromSeq) {
    member.ready = true;
    const backlog = member.backlog; member.backlog = [];
    // Всё, что вошло в снимок, повторять не нужно; состояния и подтверждения без номера проходят всегда.
    for (const [frame, seq] of backlog) if (seq === null || seq > fromSeq) sendTo(member, frame);
  }

  /* ---------- Комнаты ---------- */

  const claimSql = `UPDATE boards SET live_epoch=$2, live_until=now()+($3::int * interval '1 millisecond')
                    WHERE id=$1 AND deleted_at IS NULL AND revision=$4 AND live_epoch IS NULL RETURNING revision`;

  function newRoom(board, epoch) {
    const doc = board.document;
    return {
      id: board.id, epoch, doc, index: indexBoard(doc), docBytes: JSON.stringify(doc).length, revision: board.revision,
      seq: 0, durableSeq: 0, ring: [], ringBytes: 0, opIds: new Map(), members: new Map(),
      locked: false, startedAt: Date.now(), orphan: null, emptySince: Date.now(), closing: false,
      dirtyAt: null, lastOpAt: 0, opsSinceFlush: 0, bytesSinceFlush: 0, forceFlush: false, retryAt: 0, failures: 0,
      eph: new Map(), rosterDirty: false, snapshotCache: null, idleWarned: false, warnedEnd: false,
    };
  }

  function freeSlot(room) {
    const used = new Set([...room.members.values()].map((member) => member.slot));
    for (let slot = 0; slot < SLOT_COUNT; slot++) if (!used.has(slot)) return slot;
    return -1;
  }
  const accountRole = (info) => info.accountRole === "teacher" || info.accountRole === "admin" || info.accountRole === "creator" ? "teacher" : info.grouped ? "student" : "participant";

  function applyAccess(member, info) {
    member.boardRole = info.boardRole; member.moderator = info.moderator;
    member.name = info.name; member.avatar = info.avatar ?? {};
    member.role = accountRole(info);
  }

  async function join(ws, entry, message) {
    if (!settings.enabled) throw new ApiError(503, "Групповые доски временно отключены");
    const pending = closing.get(entry.boardId);
    if (pending) await pending.catch(() => {});
    const info = (await loadMemberAccess(pool, entry.boardId, [{ userId: entry.userId, token: entry.token }])).get(entry.userId);
    if (!info?.valid) throw new ApiError(404, "Доска не найдена или доступ закрыт");
    let room = rooms.get(entry.boardId);
    const existing = room?.members.get(entry.userId);
    if (!room) {
      if (!info.moderator || info.boardRole === "viewer") throw new ApiError(403, "Дождитесь, пока преподаватель или владелец начнёт групповую сессию");
      if (rooms.size >= settings.maxRooms) throw new ApiError(503, "Сейчас запущено слишком много групповых досок. Повторите позже.");
      room = await startRoom(entry);
    } else {
      if (room.closing) throw new ApiError(409, "Сессия завершается. Повторите подключение через несколько секунд.");
      const others = onlineMembers(room).filter((member) => member.userId !== entry.userId);
      // Одно место держится для ведущего, пока его нет в комнате: иначе класс заполнит её и преподаватель не вернётся.
      const reserve = info.moderator || others.some((member) => member.moderator && member.boardRole !== "viewer") ? 0 : limits.moderatorReserve;
      if (others.length >= limits.maxMembers - reserve) throw new ApiError(409, reserve ? "Комната заполнена: одно место оставлено преподавателю" : `Комната заполнена (${limits.maxMembers} участников)`);
    }
    if (totalConnections() >= settings.maxConnections && !(existing?.ws)) throw new ApiError(503, "Сервер занят. Повторите подключение позже.");
    let member = existing;
    if (!member) {
      const slot = freeSlot(room);
      if (slot < 0) throw new ApiError(409, "Комната заполнена");
      member = { slot, userId: entry.userId, voice: "off", ws: null, ready: false, backlog: [] };
      room.members.set(entry.userId, member);
    }
    applyAccess(member, info);
    // Новое подключение вытесняет прежнее этого же аккаунта (вторая вкладка, зависший сокет).
    if (member.ws && member.ws !== ws) { const old = member.ws; member.ws = null; old.member = null; old.room = null; rawSend(old, JSON.stringify({ type: "ended", message: "Вы открыли эту доску в другой вкладке", code: CLOSE_CODES.takeover })); old.close(CLOSE_CODES.takeover, "takeover"); }
    member.ws = ws; member.token = entry.token; member.offlineAt = null; member.lastActive = Date.now(); member.strikes = 0;
    member.buckets = { ops: new TokenBucket(limits.opsPerSec, limits.opsBurst), eph: new TokenBucket(limits.ephemeralPerSec, limits.ephemeralBurst), rtc: new TokenBucket(limits.signalsPerSec, limits.signalsBurst) };
    ws.member = member; ws.room = room;
    room.emptySince = null; refreshOrphan(room);
    await sendJoined(room, member, message.resume ?? null);
    markRoster(room);
    app.log.info({ board: room.id, epoch: room.epoch, user: member.userId, slot: member.slot, online: onlineMembers(room).length, resumed: Boolean(message.resume) }, "board group join");
  }

  async function startRoom(entry) {
    const epoch = randomUUID();
    const board = await withTransaction(pool, async (client) => {
      const { rows } = await client.query("SELECT * FROM boards WHERE id=$1 AND deleted_at IS NULL FOR UPDATE", [entry.boardId]);
      const fresh = rows[0];
      if (!fresh || fresh.assignment_item_id) throw new ApiError(404, "Доска не найдена или доступ закрыт");
      validateBoardDocument(fresh.document);
      if (fresh.live_epoch && new Date(fresh.live_until) > new Date()) throw new ApiError(409, "Доску обслуживает другая сессия. Повторите подключение через минуту.");
      await client.query("UPDATE boards SET live_epoch=$2,live_until=now()+($3::int * interval '1 millisecond') WHERE id=$1", [entry.boardId, epoch, limits.leaseMs]);
      return fresh;
    });
    const room = newRoom(board, epoch);
    rooms.set(room.id, room);
    ensureTimers();
    app.log.info({ board: room.id, epoch, moderator: entry.userId }, "board group room started");
    return room;
  }

  const totalConnections = () => { let count = 0; for (const room of rooms.values()) count += onlineMembers(room).length; return count; };

  /** Закрывает комнату: уведомляет участников, дописывает документ в БД и освобождает аренду. */
  function closeRoom(room, message, code = CLOSE_CODES.ended) {
    if (room.closing) return closing.get(room.id) ?? Promise.resolve();
    room.closing = true;
    rooms.delete(room.id);
    const finish = (async () => {
      app.log.info({ board: room.id, epoch: room.epoch, members: room.members.size, seq: room.seq, reason: message }, "board group room closed");
      const frame = JSON.stringify({ type: "ended", message, code });
      for (const member of room.members.values()) {
        const ws = member.ws;
        if (ws) { ws.member = null; ws.room = null; rawSend(ws, frame); ws.close(code, "ended"); }
      }
      room.members.clear();
      try { await db.submit(() => flushRoom(room, { release: true }), { key: `flush:${room.id}`, priority: 0 }); }
      catch (error) { app.log.warn(error, "board group final flush"); }
    })().finally(() => { closing.delete(room.id); });
    closing.set(room.id, finish);
    return finish;
  }

  /** Убирает участника: сокет закрывается, место освобождается сразу (в отличие от обрыва связи). */
  function kick(room, member, message, code = CLOSE_CODES.kicked) {
    const ws = member.ws;
    room.members.delete(member.userId);
    if (ws) { ws.member = null; ws.room = null; rawSend(ws, JSON.stringify({ type: "ended", message, code })); ws.close(code, "kicked"); }
    markRoster(room);
    afterMembership(room);
  }

  /** Пересчитывает «осиротевшую» комнату и пустую комнату после любого изменения состава. */
  function afterMembership(room) {
    const online = onlineMembers(room);
    if (!online.length) { room.emptySince ??= Date.now(); room.forceFlush = true; }
    else room.emptySince = null;
    refreshOrphan(room);
  }
  function refreshOrphan(room) {
    const hasModerator = onlineMembers(room).some((member) => member.moderator && member.boardRole !== "viewer");
    if (hasModerator) {
      room.moderatorLeftExplicitly = false;
      if (room.orphan) { room.orphan = null; broadcast(room, roomState(room)); }
      return;
    }
    if (!room.orphan && onlineMembers(room).length) {
      const now = Date.now();
      const explicit = room.moderatorLeftExplicitly === true;
      room.orphan = { since: now, until: now + limits.orphanMs, graceUntil: explicit ? now : now + limits.moderatorGraceMs };
      broadcast(room, roomState(room));
    }
  }

  /* ---------- Входящие сообщения ---------- */

  function strike(ws, member, weight = 1) {
    member.strikes += weight;
    if (member.strikes > STRIKE_LIMIT) { rawSend(ws, JSON.stringify({ type: "error", message: "Слишком много некорректных или частых сообщений" })); ws.close(CLOSE_CODES.abuse, "abuse"); }
  }

  function handleMessage(ws, raw) {
    const member = ws.member, room = ws.room;
    if (!member || !room || room.closing) return;
    let parsed;
    try { parsed = JSON.parse(raw.toString()); } catch { strike(ws, member, 5); return; }
    const message = parseClientMessage(parsed);
    if (!message) { strike(ws, member, 5); return; }
    if (parsed.type === "eph" && raw.length > limits.ephemeralBytes) { strike(ws, member, 2); return; }
    if (parsed.type === "rtc" && raw.length > limits.signalBytes) { strike(ws, member, 2); return; }
    switch (message.type) {
      case "propose": propose(room, member, message, raw.length); break;
      case "eph": ephemeral(room, member, message.msg); break;
      case "hb": member.lastHb = Date.now(); if (message.active) activity(room, member); break;
      case "voice":
        if (member.voice !== message.state) { member.voice = message.state; if (message.state !== "off") activity(room, member); markRoster(room); }
        break;
      case "rtc": relaySignal(room, member, message); break;
      case "lock":
        if (!member.moderator || member.boardRole === "viewer") { strike(ws, member, 2); return; }
        room.locked = message.locked; broadcast(room, { type: "lock", locked: room.locked, by: member.slot }); break;
      case "mute-request":
        if (!member.moderator || member.boardRole === "viewer") { strike(ws, member, 2); return; }
        for (const target of room.members.values()) if (target.ws && target !== member && (message.to === null || target.slot === message.to)) sendTo(target, { type: "mute-request", from: member.slot });
        break;
      case "sync":
        if (member.ready && member.buckets.ops.take(5)) void resync(room, member); break;
      case "leave":
        room.members.delete(member.userId); ws.member = null; ws.room = null;
        if (member.moderator) room.moderatorLeftExplicitly = !onlineMembers(room).some((other) => other.moderator);
        ws.close(1000, "leave"); markRoster(room); afterMembership(room); break;
      case "join": strike(ws, member, 5); break;
    }
  }

  async function resync(room, member) { await sendJoined(room, member, null); }

  function activity(_room, member) {
    member.lastActive = Date.now();
    if (member.idleWarned) { member.idleWarned = false; sendTo(member, { type: "idle-warning", at: null }); }
  }

  function reject(member, opId, message) { sendTo(member, { type: "rejected", opId, message }); }

  function propose(room, member, message, rawBytes) {
    const { opId, patch } = message;
    const known = room.opIds.get(opId);
    if (known) {
      if (known.authorId !== member.userId) { reject(member, opId, "Идентификатор операции уже использован"); return; }
      sendTo(member, known.frame ?? { type: "noop", opId });
      return;
    }
    if (member.boardRole === "viewer") { reject(member, opId, "Доска доступна только для просмотра"); return; }
    if (room.locked && !member.moderator) { reject(member, opId, "Сейчас редактирует только преподаватель"); return; }
    if (!member.buckets.ops.take()) { reject(member, opId, "Слишком много правок подряд"); strike(member.ws, member, 1); return; }
    activity(room, member);
    try { checkPatchShape(patch); } catch (error) { reject(member, opId, error.message); strike(member.ws, member, 2); return; }
    let adds = 0;
    for (const change of patch) if (change.collection === "objects" && change.kind === "add") adds++;
    if (room.doc.objects.length + adds > MAX_OBJECTS) { reject(member, opId, "На доске слишком много объектов"); return; }
    if (room.docBytes + rawBytes > MAX_DOC_BYTES) { reject(member, opId, "Доска превышает 4 МБ"); return; }
    let effective;
    try { effective = applyBoardPatchInPlace(room.doc, patch, room.index); }
    catch (error) {
      app.log.error(error, "board group apply failed; index rebuilt");
      room.index = indexBoard(room.doc);
      reject(member, opId, "Не удалось применить правку"); return;
    }
    if (!effective.length) {
      remember(room, opId, { authorId: member.userId, frame: null, seq: null, bytes: 64 });
      sendTo(member, { type: "noop", opId });
      return;
    }
    const seq = ++room.seq;
    const frame = JSON.stringify({ type: "committed", opId, authorId: member.userId, patch: effective, seq });
    const bytes = frame.length;
    remember(room, opId, { authorId: member.userId, frame, seq, bytes });
    room.ring.push({ seq, frame, opId, bytes }); room.ringBytes += bytes;
    while (room.ring.length > limits.ringOps || room.ringBytes > limits.ringBytes) {
      const old = room.ring.shift(); room.ringBytes -= old.bytes; room.opIds.delete(old.opId);
    }
    room.docBytes += bytes; room.bytesSinceFlush += bytes; room.opsSinceFlush++;
    const now = Date.now();
    room.lastOpAt = now; room.dirtyAt ??= now;
    broadcast(room, frame, seq);
  }
  function remember(room, opId, entry) {
    room.opIds.set(opId, entry);
    // Бесшумные операции в кольцо не попадают, поэтому их запись ограничиваем отдельно.
    if (entry.frame === null && room.opIds.size > limits.ringOps * 2) room.opIds.delete(room.opIds.keys().next().value);
  }

  function ephemeral(room, member, msg) {
    if (!member.buckets.eph.take()) { strike(member.ws, member, 0.2); return; }
    if ((msg.k === "ink" || msg.k === "field") && (member.boardRole === "viewer" || (room.locked && !member.moderator))) return;
    activity(room, member);
    let slotBuffer = room.eph.get(member.slot);
    if (!slotBuffer) room.eph.set(member.slot, slotBuffer = new Map());
    const previous = slotBuffer.get(msg.k);
    // Дельты штриха склеиваются, чтобы пачка не теряла промежуточные точки; остальное — «последнее значение».
    if (msg.k === "ink" && previous?.pts && msg.pts && msg.from === previous.from + previous.pts.length && previous.pts.length + msg.pts.length <= 2400 * 3) {
      previous.pts = previous.pts.concat(msg.pts);
      if (msg.color) previous.color = msg.color;
    } else slotBuffer.set(msg.k, msg);
    ensureEphTimer();
  }

  function relaySignal(room, member, message) {
    if (member.voice === "off") return;
    if (!member.buckets.rtc.take()) { strike(member.ws, member, 0.5); return; }
    const target = [...room.members.values()].find((item) => item.slot === message.to);
    if (!target?.ws || target === member || target.voice === "off") return;
    sendTo(target, { type: "rtc", from: member.slot, data: message.data });
  }

  /* ---------- Пакетная рассылка эфемерных данных ---------- */

  function ensureEphTimer() {
    if (ephTimer || stopped) return;
    ephTimer = setTimeout(function run() {
      ephTimer = null;
      flushEphemeral();
      if (rooms.size && !stopped) { ephTimer = setTimeout(run, ephDelay); ephTimer.unref(); }
    }, ephDelay);
    ephTimer.unref();
  }

  function flushEphemeral() {
    // Под нагрузкой реже: сначала страдают курсоры, а не правки и звук.
    ephDelay = load.state().elu > 0.8 ? limits.cursorTickMs * 2 : limits.cursorTickMs;
    for (const room of rooms.values()) {
      if (room.rosterDirty) { room.rosterDirty = false; broadcastNow(room, { type: "roster", members: roster(room) }); }
      if (!room.eph.size) continue;
      const items = [];
      for (const [slot, kinds] of room.eph) for (const msg of kinds.values()) items.push([slot, msg]);
      room.eph.clear();
      const frame = JSON.stringify({ type: "eph", items });
      for (const member of room.members.values()) {
        const ws = member.ws;
        if (!ws || !member.ready || ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > DROP_EPHEMERAL_BYTES) continue;
        ws.send(frame);
      }
    }
  }

  /* ---------- Запись в БД ---------- */

  async function flushRoom(room, { release = false } = {}) {
    const dirty = Boolean(room.dirtyAt);
    if (!dirty && !release) return;
    if (!dirty && release && room.leaseLost) return;
    const flushSeq = room.seq;
    const previous = { dirtyAt: room.dirtyAt, ops: room.opsSinceFlush, bytes: room.bytesSinceFlush };
    const json = dirty ? JSON.stringify(room.doc) : null;
    if (json) room.docBytes = json.length;
    room.dirtyAt = null; room.opsSinceFlush = 0; room.bytesSinceFlush = 0; room.forceFlush = false;
    try {
      const access = await withTransaction(pool, async (client) => {
        const { rows } = await client.query("SELECT live_epoch::text AS epoch, revision, deleted_at FROM boards WHERE id=$1 FOR UPDATE", [room.id]);
        const row = rows[0];
        // Аренду мог обнулить мутатор прав: тогда её можно вернуть, если доску не меняли помимо сессии.
        if (!row || row.deleted_at || (row.epoch && row.epoch !== room.epoch) || row.revision !== room.revision) throw new LeaseLost();
        if (json) {
          const result = await client.query(
            `UPDATE boards SET document=$2::jsonb, revision=revision+1, updated_at=now(),
               live_epoch=${release ? "NULL" : "$3"}, live_until=${release ? "NULL" : "now()+($4::int * interval '1 millisecond')"}
             WHERE id=$1 RETURNING revision`, release ? [room.id, json] : [room.id, json, room.epoch, limits.leaseMs]);
          room.revision = result.rows[0].revision;
        } else if (release) {
          await client.query("UPDATE boards SET live_epoch=NULL, live_until=NULL WHERE id=$1", [room.id]);
        } else if (!row.epoch) {
          await client.query("UPDATE boards SET live_epoch=$2, live_until=now()+($3::int * interval '1 millisecond') WHERE id=$1", [room.id, room.epoch, limits.leaseMs]);
        }
        if (release || !room.members.size) return null;
        const queried = [...room.members.values()].filter((member) => member.token);
        const result = await loadMemberAccess(client, room.id, queried);
        result.only = new Set(queried.map((member) => member.userId));
        return result;
      });
      room.failures = 0; room.retryAt = 0; room.lastFlushAt = Date.now();
      if (flushSeq > room.durableSeq) { room.durableSeq = flushSeq; if (!release) broadcast(room, { type: "durable", seq: flushSeq }); }
      if (access && !room.closing) applyMemberAccess(room, access, access.only);
    } catch (error) {
      if (error instanceof LeaseLost) {
        room.leaseLost = true;
        app.log.warn({ board: room.id }, "board group lease lost");
        if (!room.closing) void closeRoom(room, "Доска изменена вне сессии. Несохранённые правки остались в вашей локальной копии.");
        return;
      }
      room.dirtyAt = previous.dirtyAt ?? Date.now(); room.opsSinceFlush += previous.ops; room.bytesSinceFlush += previous.bytes;
      room.failures++; room.retryAt = Date.now() + Math.min(30_000, 1000 * 2 ** Math.min(room.failures, 5));
      app.log.warn({ board: room.id, failures: room.failures, message: error.message }, "board group flush failed");
    }
  }

  /** Применяет свежие права: исключает вышедших и потерявших доступ, обновляет роли оставшихся. */
  function applyMemberAccess(room, access, only = null) {
    if (access.gone) { void closeRoom(room, "Доска удалена или доступ закрыт"); return; }
    let changed = false;
    for (const member of [...room.members.values()]) {
      if (!member.token || (only && !only.has(member.userId))) continue;
      const info = access.get(member.userId);
      if (!info?.valid) { kick(room, member, "Доступ к доске закрыт или вы вышли из аккаунта"); continue; }
      const before = `${member.boardRole}|${member.moderator}|${member.name}`;
      applyAccess(member, info);
      if (before !== `${member.boardRole}|${member.moderator}|${member.name}`) changed = true;
    }
    if (changed) { markRoster(room); refreshOrphan(room); }
  }

  /** Сверка прав по событию или таймеру; вместе с ней возвращается аренда, если её обнулил мутатор прав. */
  function recheck(ids = null) {
    for (const room of [...rooms.values()]) {
      if (ids && !ids.has(room.id)) continue;
      db.submit(async () => {
        const queried = [...room.members.values()].filter((member) => member.token);
        if (rooms.get(room.id) !== room || !queried.length) return;
        const access = await loadMemberAccess(pool, room.id, queried);
        if (rooms.get(room.id) !== room) return;
        if (access.epoch === null && !access.gone) {
          const { rowCount } = await pool.query(claimSql, [room.id, room.epoch, limits.leaseMs, room.revision]);
          // Параллельная запись документа уже вернула аренду сама: это не потеря.
          const current = rowCount ? null : (await pool.query("SELECT live_epoch::text AS epoch FROM boards WHERE id=$1", [room.id])).rows[0];
          if (!rowCount && current?.epoch !== room.epoch) { void closeRoom(room, "Доска изменена вне сессии. Несохранённые правки остались в вашей локальной копии."); return; }
        } else if (access.epoch && access.epoch !== room.epoch) { void closeRoom(room, "Сессию вытеснила другая. Подключитесь заново."); return; }
        applyMemberAccess(room, access, new Set(queried.map((member) => member.userId)));
      }, { key: `recheck:${room.id}`, priority: 2 }).catch((error) => app.log.warn(error, "board group recheck"));
    }
  }

  /* ---------- Жизненный цикл ---------- */

  function tick() {
    const now = Date.now();
    const state = load.state();
    for (const room of [...rooms.values()]) {
      if (room.closing) continue;
      // Время жизни.
      if (now - room.startedAt >= limits.maxSessionMs) { void closeRoom(room, "Достигнут предел длительности сессии (6 часов). Начните новую.", CLOSE_CODES.ended); continue; }
      if (!room.warnedEnd && now - room.startedAt >= limits.maxSessionMs - 5 * 60_000) { room.warnedEnd = true; broadcast(room, roomState(room, now)); }
      if (room.emptySince && now - room.emptySince >= limits.emptyGraceMs) { void closeRoom(room, "Все участники вышли", CLOSE_CODES.ended); continue; }
      if (room.orphan && now >= room.orphan.until) { void closeRoom(room, "Преподаватель не вернулся. Сессия закрыта, правки сохранены.", CLOSE_CODES.ended); continue; }
      for (const member of [...room.members.values()]) {
        if (!member.ws) {
          if (member.offlineAt && now - member.offlineAt >= limits.resumeWindowMs) { room.members.delete(member.userId); markRoster(room); }
          continue;
        }
        member.strikes = Math.max(0, member.strikes - 10);
        const idle = now - member.lastActive;
        if (idle >= limits.idleMs) {
          rawSend(member.ws, JSON.stringify({ type: "ended", message: "Вы долго не были активны. Подключитесь снова, когда вернётесь.", code: CLOSE_CODES.idle }));
          const ws = member.ws; ws.member = null; ws.room = null; ws.close(CLOSE_CODES.idle, "idle");
          room.members.delete(member.userId); markRoster(room); afterMembership(room);
        } else if (idle >= limits.idleWarnMs && !member.idleWarned) {
          member.idleWarned = true; sendTo(member, { type: "idle-warning", at: member.lastActive + limits.idleMs });
        }
      }
      if (room.retryAt > now) continue;
      const plan = planFlush(room, now, state, { waiting: pool.waitingCount }, FLUSH);
      if (plan !== "none" && plan !== "wait") void db.submit(() => flushRoom(room), { key: `flush:${room.id}`, priority: plan === "now" ? 1 : 2 }).catch(() => {});
    }
    if (!rooms.size && !closing.size) stopTimers();
  }
  function ensureTimers() {
    if (tickTimer || stopped) return;
    tickTimer = setInterval(tick, 1000); tickTimer.unref();
  }
  function stopTimers() { clearInterval(tickTimer); tickTimer = null; }

  /* ---------- Сокеты ---------- */

  wss.on("connection", (ws) => {
    ws.lastPong = Date.now(); ws.lastPing = 0; ws.member = null; ws.room = null;
    ws.on("pong", () => { ws.lastPong = Date.now(); });
    let joining = false;
    const timeout = setTimeout(() => { if (!ws.room) ws.close(); }, 10_000);
    timeout.unref();
    ws.on("message", (raw) => {
      if (ws.room) { try { handleMessage(ws, raw); } catch (error) { app.log.warn(error, "board group message"); } return; }
      if (joining) return;
      let message;
      try { message = parseClientMessage(JSON.parse(raw.toString())); } catch { message = null; }
      if (message?.type !== "join") { rawSend(ws, JSON.stringify({ type: "error", message: "Нужно подключиться" })); ws.close(); return; }
      joining = true;
      const entry = takeTicket(message.ticket, "group");
      if (!entry) { rawSend(ws, JSON.stringify({ type: "error", message: "Приглашение подключения устарело" })); ws.close(); return; }
      locks.run(entry.boardId, () => join(ws, entry, message)).then(() => { clearTimeout(timeout); }).catch((error) => {
        if (!(error instanceof ApiError)) app.log.warn(error, "board group join");
        rawSend(ws, JSON.stringify({ type: "error", message: error instanceof ApiError ? error.message : "Не удалось подключиться", status: error.status ?? 500 }));
        ws.close();
      });
    });
    ws.on("error", () => ws.close());
    ws.on("close", (code) => {
      clearTimeout(timeout);
      const member = ws.member, room = ws.room;
      if (!member || !room || member.ws !== ws) return;
      member.ws = null; member.ready = false; member.offlineAt = Date.now();
      ws.member = null; ws.room = null;
      app.log.info({ board: room.id, user: member.userId, code }, "board group socket closed");
      markRoster(room);
      if (!room.closing) afterMembership(room);
    });
  });

  /* ---------- Служебное ---------- */

  return {
    wss,
    leaseItems: () => [...rooms.values()].filter((room) => !room.closing).map((room) => ({ id: room.id, epoch: room.epoch })),
    leaseLost(id) {
      const room = rooms.get(id);
      if (room) { room.leaseLost = true; void closeRoom(room, "Доска изменена вне сессии. Несохранённые правки остались в вашей локальной копии."); }
    },
    recheck,
    tick,
    sockets: () => wss.clients,
    hasRoom: (boardId) => rooms.has(boardId) || closing.has(boardId),
    stats() {
      return {
        enabled: settings.enabled, rooms: rooms.size, connections: totalConnections(), limits: { maxRooms: settings.maxRooms, maxConnections: settings.maxConnections, maxMembers: limits.maxMembers },
        scheduler: db.stats(), load: load.state(), pool: { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount },
        list: [...rooms.values()].map((room) => ({
          board: room.id, members: room.members.size, online: onlineMembers(room).length, seq: room.seq, durableSeq: room.durableSeq, docBytes: room.docBytes,
          dirty: Boolean(room.dirtyAt), ring: room.ring.length, orphan: Boolean(room.orphan), locked: room.locked, ageSec: Math.round((Date.now() - room.startedAt) / 1000),
        })),
      };
    },
    /** Мягкое завершение: документ сохраняется, участники получают «сервер перезапускается» и вернутся с резюме. */
    async shutdown() {
      stopped = true;
      clearTimeout(ephTimer); stopTimers();
      await Promise.all([...rooms.values()].map((room) => closeRoom(room, "Сервер перезапускается. Подключитесь заново через минуту.", CLOSE_CODES.restarting)));
      await Promise.all([...closing.values()]);
      for (const client of wss.clients) client.terminate();
      wss.close();
    },
  };
}
