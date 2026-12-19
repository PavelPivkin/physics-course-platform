import cors from "@fastify/cors";
import Fastify from "fastify";
import { createBotHandler } from "./bot-handler.mjs";
import { configuredBots, friendLinks, linkMessengerLinks, loginLinks, parseMaxUpdate, parseTelegramUpdate, sendBotMessage } from "./bots.mjs";
import { escapeMarkdown, siteLink } from "./bot-text.mjs";
import { answerQuestion, createBattle, getBattle, getRoundPackage, listBattles, markBattleSeen, openQuestion, pickTopic } from "./battles.mjs";
import { battleFromBot, befriendDevBots, challengeFromBot, createDevGroup, isDevBot, scheduleBotBattle, scheduleBotReply } from "./devbots.mjs";
import {
  acceptInvite,
  ApiError,
  createDuel,
  createLinkToken,
  createLoginSession,
  findAuthUser,
  getLeague,
  getMe,
  getNotifyTarget,
  getPlayerState,
  importGuestState,
  listDuels,
  listFriends,
  pollLinkToken,
  pollLoginSession,
  processEvents,
  revokeSession,
  savePushSubscription,
  submitDuel,
  unlinkMessenger,
  updateSettings,
} from "./service.mjs";
import { secretsMatch } from "./tokens.mjs";
import { registerTelegramRelay } from "./telegram-outbox.mjs";
import { createBoard, getBoard, listBoards, updateBoard, listBoardMembers, setBoardAccess, deleteBoard, listBoardContacts, getBoardLink, setBoardLink, joinBoardLink, setBoardGroup } from "./boards.mjs";
import { registerBoardLive } from "./board-live.mjs";
import { createGroup, getGroup, joinInvite, leaveGroup, listGroupBoards, listGroups, listMembers, previewInvite, removeMember, setInvite, setMemberLabel, updateGroup } from "./groups.mjs";
import { listStudents, setStudentLabel } from "./students.mjs";
import { rosterStudentOgeProgress, groupOgeProgress, myOgeReport, studentOgeProgress } from "./oge-progress.mjs";
import {
  createAssignment,
  getAssignment,
  getAssignmentProgress,
  listAssignments,
  publishAssignment,
  reviewAssignmentItem,
  setAssignmentItems,
  submitAssignmentItem,
  updateAssignment,
  createStudentAssignment, listStudentAssignments, listMyPersonalAssignments,
} from "./assignments.mjs";
import { confirmHomeworkFromBoard } from "./homework-progress.mjs";
import { registerBankRoutes } from "./bank.mjs";
import { registerTestsRoutes } from "./tests.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Собирает Fastify-приложение. `deps.send` можно подменить в тестах. */
export function buildApp({ pool, config, send = sendBotMessage, logger = true }) {
  const app = Fastify({ logger, bodyLimit: 256 * 1024, trustProxy: true });

  app.register(cors, {
    origin: (origin, callback) => {
      // Запросы без Origin (вебхуки, curl) пропускаем; браузерам разрешены только перечисленные источники.
      if (!origin || config.allowedOrigins.includes(origin)) callback(null, true);
      else callback(null, false);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["content-type", "authorization"],
    maxAge: 86400,
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) return reply.code(error.status).send({ error: error.message });
    if (error.validation || error.statusCode === 400) return reply.code(400).send({ error: "Некорректный запрос" });
    request.log.error(error);
    return reply.code(500).send({ error: "Внутренняя ошибка сервера" });
  });

  async function requireUser(request) {
    const header = String(request.headers.authorization ?? "");
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    const userId = token ? await findAuthUser(pool, token) : null;
    if (!userId) throw new ApiError(401, "Нужен вход через бота");
    request.userId = userId;
    request.sessionToken = token;
  }
  const authed = { preHandler: requireUser };
  registerBoardLive(app, pool, config, authed);
  registerBankRoutes(app, pool, authed);
  registerTestsRoutes(app, pool, authed);

  /* ----- Служебное ----- */
  app.get("/api/health", async () => {
    await pool.query("SELECT 1");
    return { ok: true, dev: config.devBots };
  });

  /* ----- Вход через бота ----- */
  app.post("/api/auth/bot-session", async () => {
    const session = await createLoginSession(pool, config);
    return { ...session, links: loginLinks(config, session.token) };
  });

  app.get("/api/auth/bot-session/:token", async (request) => {
    const token = String(request.params.token);
    if (token.length < 16 || token.length > 100) throw new ApiError(400, "Некорректный токен");
    return pollLoginSession(pool, config, token);
  });

  app.post("/api/auth/logout", authed, async (request) => {
    await revokeSession(pool, request.sessionToken);
    return { ok: true };
  });

  const handleBotStart = createBotHandler({
    pool,
    config,
    send,
    onNewUser: config.devBots ? (userId) => befriendDevBots(pool, userId) : undefined,
  });
  app.decorate("handleBotStart", handleBotStart);

  app.post("/webhooks/telegram", async (request, reply) => {
    if (!secretsMatch(config.telegram.webhookSecret, request.headers["x-telegram-bot-api-secret-token"])) {
      return reply.code(401).send({ error: "forbidden" });
    }
    await handleBotStart(parseTelegramUpdate(request.body));
    return { ok: true };
  });

  registerTelegramRelay(app, pool, config);

  app.post("/webhooks/max", async (request, reply) => {
    if (!secretsMatch(config.max.webhookSecret, request.headers["x-max-bot-api-secret"])) {
      return reply.code(401).send({ error: "forbidden" });
    }
    await handleBotStart(parseMaxUpdate(request.body));
    return { ok: true };
  });

  /* ----- Профиль и состояние ----- */
  /** Профиль вместе со ссылками-приглашениями и списком настроенных ботов. */
  const meResponse = (me) => ({ ...me, invite: friendLinks(config, me.friendCode), bots: configuredBots(config) });

  app.get("/api/me", authed, async (request) => meResponse(await getMe(pool, request.userId)));

  app.put("/api/me", authed, async (request) => meResponse(await updateSettings(pool, request.userId, request.body ?? {})));

  /* ----- Привязка мессенджеров и выбор канала уведомлений ----- */
  app.post("/api/me/link", authed, async (request) => {
    const session = await createLinkToken(pool, config, request.userId);
    return { ...session, links: linkMessengerLinks(config, session.token) };
  });

  app.get("/api/me/link/:token", authed, async (request) => {
    const token = String(request.params.token);
    if (token.length < 16 || token.length > 100) throw new ApiError(400, "Некорректный токен");
    return pollLinkToken(pool, request.userId, token);
  });

  app.post("/api/me/unlink", authed, async (request) => meResponse(await unlinkMessenger(pool, request.userId, request.body?.channel)));

  const lastTest = new Map();
  app.post("/api/me/notify-test", authed, async (request) => {
    const target = await getNotifyTarget(pool, request.userId);
    if (!target) throw new ApiError(409, "Не выбран мессенджер для уведомлений");
    const previous = lastTest.get(request.userId) ?? 0;
    if (Date.now() - previous < 30_000) throw new ApiError(429, "Подождите полминуты перед следующей проверкой");
    lastTest.set(request.userId, Date.now());
    try {
      const delivered = await send(config, target.channel, target.target, `Проверка связи: сюда будут приходить напоминания о серии и вызовы на дуэль. Открыть можно ${siteLink(config, "/profile/", "профиль")}.`);
      if (!delivered) throw new Error("not configured");
    } catch {
      throw new ApiError(502, "Не удалось отправить сообщение. Откройте бота и нажмите «Запустить» ещё раз, затем повторите проверку.");
    }
    return { ok: true, channel: target.channel };
  });

  app.get("/api/me/oge-report", authed, async (request) => myOgeReport(pool, request.userId));

  app.get("/api/state", authed, async (request) => ({ state: await getPlayerState(pool, request.userId) }));

  app.post("/api/state/import", authed, async (request) => importGuestState(pool, request.userId, request.body?.state));

  app.post("/api/events", authed, async (request) => processEvents(pool, config, request.userId, request.body?.events));

  /* ----- Сохранённые доски: один владелец, индивидуальные права участников ----- */
  app.get("/api/boards", authed, async (request) => ({ boards: await listBoards(pool, request.userId) }));
  app.get("/api/boards/contacts", authed, async (request) => ({ contacts: await listBoardContacts(pool, request.userId) }));
  app.post("/api/boards", authed, async (request) => createBoard(pool, request.userId, request.body ?? {}));
  app.get("/api/boards/:id", authed, async (request) => getBoard(pool, request.userId, request.params.id));
  app.delete("/api/boards/:id", authed, async (request) => deleteBoard(pool, request.userId, request.params.id));
  app.put("/api/boards/:id", { ...authed, bodyLimit: 4 * 1024 * 1024 + 4096 }, async (request) => updateBoard(pool, request.userId, request.params.id, request.body ?? {}));
  app.get("/api/boards/:id/access", authed, async (request) => ({ members: await listBoardMembers(pool, request.userId, request.params.id) }));
  app.put("/api/boards/:id/access", authed, async (request) => setBoardAccess(pool, request.userId, request.params.id, request.body ?? {}));
  app.get("/api/boards/:id/link", authed, async (request) => getBoardLink(pool, request.userId, request.params.id));
  app.put("/api/boards/:id/link", authed, async (request) => setBoardLink(pool, request.userId, request.params.id, request.body ?? {}));
  app.put("/api/boards/:id/group", authed, async (request) => setBoardGroup(pool, request.userId, request.params.id, request.body ?? {}));
  app.post("/api/boards/:id/join-link", authed, async (request) => joinBoardLink(pool, request.userId, request.params.id, request.body ?? {}));

  /* ----- Учебные группы: преподаватели ведут состав и приглашение, ученики вступают по ссылке ----- */
  app.get("/api/groups", authed, async (request) => ({ groups: await listGroups(pool, request.userId) }));
  app.post("/api/groups", authed, async (request) => createGroup(pool, request.userId, request.body ?? {}));
  app.get("/api/groups/:id", authed, async (request) => getGroup(pool, request.userId, request.params.id));
  app.patch("/api/groups/:id", authed, async (request) => updateGroup(pool, request.userId, request.params.id, request.body ?? {}));
  app.get("/api/groups/:id/members", authed, async (request) => ({ members: await listMembers(pool, request.userId, request.params.id) }));
  app.get("/api/groups/:id/oge-progress", authed, async (request) => groupOgeProgress(pool, request.userId, request.params.id));
  app.get("/api/groups/:id/oge-progress/:userId", authed, async (request) => studentOgeProgress(pool, request.userId, request.params.id, request.params.userId));
  app.patch("/api/groups/:id/members/:userId", authed, async (request) => setMemberLabel(pool, request.userId, request.params.id, request.params.userId, request.body ?? {}));
  app.delete("/api/groups/:id/members/:userId", authed, async (request) => removeMember(pool, request.userId, request.params.id, request.params.userId));
  app.put("/api/groups/:id/invite", authed, async (request) => setInvite(pool, request.userId, request.params.id, request.body ?? {}));
  app.get("/api/groups/:id/boards", authed, async (request) => ({ boards: await listGroupBoards(pool, request.userId, request.params.id) }));
  app.get("/api/groups/:id/assignments", authed, async (request) => ({ assignments: await listAssignments(pool, request.userId, request.params.id) }));
  app.post("/api/groups/:id/assignments", authed, async (request) => createAssignment(pool, request.userId, request.params.id, request.body ?? {}));
  app.post("/api/groups/:id/leave", authed, async (request) => leaveGroup(pool, request.userId, request.params.id));

  /* ----- Домашние работы: черновик, публикация, сдача и проверка пунктов ----- */
  app.get("/api/assignments/:id", authed, async (request) => getAssignment(pool, request.userId, request.params.id));
  app.patch("/api/assignments/:id", authed, async (request) => updateAssignment(pool, request.userId, request.params.id, request.body ?? {}));
  app.put("/api/assignments/:id/items", authed, async (request) => setAssignmentItems(pool, request.userId, request.params.id, request.body ?? {}));
  app.post("/api/assignments/:id/publish", authed, async (request) => publishAssignment(pool, config, request.userId, request.params.id, send));
  app.get("/api/assignments/:id/progress", authed, async (request) => getAssignmentProgress(pool, request.userId, request.params.id));
  app.post("/api/assignments/:id/items/:itemId/submit", authed, async (request) => submitAssignmentItem(pool, request.userId, request.params.id, request.params.itemId));
  app.post("/api/assignments/:id/items/:itemId/check-board", authed, async (request) => confirmHomeworkFromBoard(pool, request.userId, request.params.id, request.params.itemId));
  app.post("/api/assignments/:id/items/:itemId/review", authed, async (request) => reviewAssignmentItem(pool, request.userId, request.params.id, request.params.itemId, request.body ?? {}));
  app.get("/api/invites/:token", authed, async (request) => previewInvite(pool, request.userId, request.params.token));
  app.post("/api/invites/:token/join", authed, async (request) => joinInvite(pool, request.userId, request.params.token, request.body ?? {}));

  /* ----- Друзья, дуэли, лиги ----- */
  app.get("/api/students", authed, async (request) => ({ students: await listStudents(pool, request.userId) }));
  app.patch("/api/students/:id", authed, async (request) => setStudentLabel(pool, request.userId, request.params.id, request.body ?? {}));
  app.get("/api/students/:id/oge-progress", authed, async (request) => rosterStudentOgeProgress(pool, request.userId, request.params.id));
  app.get("/api/students/:id/assignments", authed, async (request) => ({ assignments: await listStudentAssignments(pool, request.userId, request.params.id) }));
  app.post("/api/students/:id/assignments", authed, async (request) => createStudentAssignment(pool, request.userId, request.params.id, request.body ?? {}));
  app.get("/api/me/assignments", authed, async (request) => ({ assignments: await listMyPersonalAssignments(pool, request.userId) }));

  app.get("/api/friends", authed, async (request) => ({ friends: await listFriends(pool, request.userId) }));

  app.post("/api/friends/accept", authed, async (request) => {
    const code = String(request.body?.code ?? "").trim();
    if (code.length < 4 || code.length > 20) throw new ApiError(400, "Некорректный код");
    return acceptInvite(pool, request.userId, code);
  });

  app.get("/api/duels", authed, async (request) => ({ duels: await listDuels(pool, request.userId) }));

  app.post("/api/duels", authed, async (request) => {
    const friendId = String(request.body?.friendId ?? "");
    if (!UUID.test(friendId)) throw new ApiError(400, "Некорректный друг");
    const duel = await createDuel(pool, request.userId, friendId);
    if (config.devBots && (await isDevBot(pool, friendId))) {
      scheduleBotReply(pool, friendId, duel.id, duel.questions.map((question) => question.id), request.log);
    } else {
      notifyOpponent(friendId, request.userId).catch((error) => request.log.warn(error, "duel notification failed"));
    }
    return duel;
  });

  app.post("/api/duels/:id/submit", authed, async (request) => {
    if (!UUID.test(String(request.params.id))) throw new ApiError(400, "Некорректная дуэль");
    return submitDuel(pool, request.userId, request.params.id, request.body?.answers);
  });


  /* ----- Борьба умов: пошаговая дуэль 1×1 ----- */
  /** Сообщение игроку в тот бот, где он подключил уведомления. Ботам-тестерам ничего не отправляется. */
  async function notifyUser(userId, text) {
    const { rows } = await pool.query(
      "SELECT notify_channel, notify_enabled, max_user_id, telegram_user_id FROM users WHERE id = $1",
      [userId],
    );
    const row = rows[0];
    if (!row?.notify_enabled || !row.notify_channel) return;
    const target = row.notify_channel === "max" ? row.max_user_id : row.telegram_user_id;
    if (target) await send(config, row.notify_channel, target, text);
  }
  const battleNotify = (request) => (userId, text) =>
    notifyUser(userId, text).catch((error) => request.log.warn(error, "battle notification failed"));
  const battleOpts = (request) => ({ notify: battleNotify(request), config });

  /** После хода человека тестовый бот отвечает сам (только DEV_BOTS=true). */
  async function afterBattleMove(request, battleId) {
    if (!config.devBots) return;
    const { rows } = await pool.query("SELECT challenger_id, opponent_id FROM battles WHERE id = $1", [battleId]);
    const row = rows[0];
    if (!row) return;
    const otherId = row.challenger_id === request.userId ? row.opponent_id : row.challenger_id;
    if (await isDevBot(pool, otherId)) scheduleBotBattle(pool, otherId, battleId, { log: request.log, notify: battleNotify(request), config });
  }

  app.get("/api/battles", authed, async (request) => listBattles(pool, request.userId, battleOpts(request)));

  app.post("/api/battles", authed, async (request) => {
    const battle = await createBattle(pool, request.userId, String(request.body?.friendId ?? ""));
    const state = await getBattle(pool, request.userId, battle.id, battleOpts(request));
    // Тестовый бот ждёт, пока вы выберете тему; живому другу уходит приглашение.
    if (!(config.devBots && (await isDevBot(pool, state.opponent.id)))) {
      const me = await getMe(pool, request.userId);
      notifyUser(state.opponent.id, `${escapeMarkdown(me.displayName)} бросает тебе вызов в Борьбе умов: 6 раундов, ходы по очереди. Открой ${siteLink(config, "/battle/", "Борьбу умов")}, чтобы принять.`).catch((error) =>
        request.log.warn(error, "battle invitation failed"),
      );
    }
    return state;
  });

  app.get("/api/battles/:id", authed, async (request) =>
    getBattle(pool, request.userId, request.params.id, battleOpts(request)),
  );

  app.post("/api/battles/:id/rounds/:round/pick", authed, async (request) => {
    const result = await pickTopic(pool, request.userId, request.params.id, request.params.round, String(request.body?.node ?? ""), battleOpts(request));
    await afterBattleMove(request, request.params.id);
    return result;
  });

  app.get("/api/battles/:id/rounds/:round/play", authed, async (request) =>
    getRoundPackage(pool, request.userId, request.params.id, request.params.round, battleOpts(request)),
  );

  app.post("/api/battles/:id/rounds/:round/questions/:index/open", authed, async (request) =>
    openQuestion(pool, request.userId, request.params.id, request.params.round, request.params.index, battleOpts(request)),
  );

  app.post("/api/battles/:id/rounds/:round/questions/:index/answer", authed, async (request) => {
    const result = await answerQuestion(pool, request.userId, request.params.id, request.params.round, request.params.index, request.body?.response, {
      notify: battleNotify(request),
      config,
    });
    if (result.roundComplete) await afterBattleMove(request, request.params.id);
    return result;
  });

  app.post("/api/battles/:id/seen", authed, async (request) => {
    if (!UUID.test(String(request.params.id))) throw new ApiError(400, "Некорректный матч");
    return markBattleSeen(pool, request.userId, request.params.id);
  });

  app.get("/api/league", authed, async (request) => getLeague(pool, request.userId));

  /* ----- Помощники для ручной проверки (только DEV_BOTS=true) ----- */
  if (config.devBots) {
    app.post("/api/dev/challenge", authed, async (request) => challengeFromBot(pool, request.userId));
    app.post("/api/dev/battle", authed, async (request) => battleFromBot(pool, request.userId, { notify: battleNotify(request), config, log: request.log }));
    app.post("/api/dev/group", authed, async (request) => createDevGroup(pool, request.userId));
    app.post("/api/dev/befriend", authed, async (request) => ({ created: await befriendDevBots(pool, request.userId) }));
  }

  /* ----- Web Push ----- */
  app.post("/api/push/subscribe", authed, async (request) => {
    await savePushSubscription(pool, request.userId, request.body?.subscription);
    return { ok: true };
  });

  /** Вызов на дуэль приходит другу в тот же бот, где он нажал «Запустить». */
  async function notifyOpponent(opponentId, challengerId) {
    const { rows } = await pool.query(
      `SELECT o.notify_channel, o.notify_enabled, o.max_user_id, o.telegram_user_id, c.display_name
         FROM users o, users c WHERE o.id = $1 AND c.id = $2`,
      [opponentId, challengerId],
    );
    const row = rows[0];
    if (!row?.notify_enabled || !row.notify_channel) return;
    const target = row.notify_channel === "max" ? row.max_user_id : row.telegram_user_id;
    if (target) await send(config, row.notify_channel, target, `${escapeMarkdown(row.display_name)} зовёт тебя на дуэль: 5 вопросов по физике. Открой ${siteLink(config, "/duels/", "дуэль")} и прими вызов.`);
  }

  return app;
}
