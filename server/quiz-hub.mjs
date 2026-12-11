import { singleQuestions } from "../src/lib/bank/published.ts";

/**
 * Хаб синхронных квиз-комнат. Чистая state-machine: сеть и таймеры передаются снаружи,
 * поэтому её можно проверять тестами без сокетов и без ожидания.
 *
 * Режимы:
 *  - blitz: каждый играет за себя, очки за верный ответ и скорость;
 *  - coop: команда отвечает на те же вопросы вместе, общий счёт — число верных ответов.
 */

export const QUIZ_LIMITS = {
  maxPlayers: 12,
  minPlayersToStart: 1,
  questionCount: 8,
  questionSeconds: 20,
  revealSeconds: 4,
  basePoints: 100,
  speedBonus: 50,
  roomIdleMinutes: 30,
};

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const AVATAR_KEYS = ["headShape", "skinTone", "hairStyle", "hairColor", "eyes", "nose", "mouth", "face", "eyewear", "headwear", "outfit", "background", "frame", "companion", "titleId"];
const QUIZ_POOL = singleQuestions.filter((question) => !question.visual);

/** Принимаем только известные поля аватара с короткими строками: клиенту нельзя подсунуть произвольные данные. */
export function sanitizeAvatar(raw) {
  const result = {};
  if (!raw || typeof raw !== "object") return result;
  for (const key of AVATAR_KEYS) {
    const value = raw[key];
    if (typeof value === "string" && /^[a-z0-9_-]{1,24}$/i.test(value)) result[key] = value;
  }
  return result;
}

export function sanitizeName(raw) {
  const clean = String(raw ?? "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 24);
  return clean || "Игрок";
}

function pickQuestions(count, random) {
  const copy = [...QUIZ_POOL];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy.slice(0, count);
}

export function scoreAnswer({ correct, remainingMs, totalMs }) {
  if (!correct) return 0;
  const ratio = Math.max(0, Math.min(1, remainingMs / totalMs));
  return QUIZ_LIMITS.basePoints + Math.round(QUIZ_LIMITS.speedBonus * ratio);
}

export class QuizHub {
  /**
   * @param {{ send: (connId: string, payload: object) => void,
   *           setTimer: (fn: () => void, ms: number) => unknown,
   *           clearTimer: (handle: unknown) => void,
   *           now?: () => number, random?: () => number }} io
   */
  constructor(io) {
    this.io = io;
    this.now = io.now ?? Date.now;
    this.random = io.random ?? Math.random;
    this.rooms = new Map();
    this.connToRoom = new Map();
  }

  /* ---------- Вход сообщений ---------- */

  handle(connId, message) {
    switch (message?.type) {
      case "quiz:create": return this.create(connId, message);
      case "quiz:join": return this.join(connId, message);
      case "quiz:start": return this.start(connId);
      case "quiz:answer": return this.answer(connId, message);
      case "quiz:leave": return this.disconnect(connId);
      default: return this.error(connId, "Неизвестная команда");
    }
  }

  error(connId, text) {
    this.io.send(connId, { type: "quiz:error", message: text });
  }

  /* ---------- Комнаты ---------- */

  newCode() {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      let code = "";
      for (let index = 0; index < 5; index += 1) code += CODE_ALPHABET[Math.floor(this.random() * CODE_ALPHABET.length)];
      if (!this.rooms.has(code)) return code;
    }
    return null;
  }

  create(connId, message) {
    if (this.connToRoom.has(connId)) return this.error(connId, "Вы уже в комнате");
    const mode = message.mode === "coop" ? "coop" : "blitz";
    const code = this.newCode();
    if (!code) return this.error(connId, "Не удалось создать комнату, попробуйте ещё раз");
    const room = {
      code,
      mode,
      hostId: connId,
      phase: "lobby",
      players: new Map(),
      questions: [],
      index: -1,
      answers: new Map(),
      deadline: 0,
      timer: null,
      lastActivity: this.now(),
    };
    this.rooms.set(code, room);
    this.addPlayer(room, connId, message);
    this.broadcastLobby(room, "quiz:joined");
  }

  join(connId, message) {
    if (this.connToRoom.has(connId)) return this.error(connId, "Вы уже в комнате");
    const room = this.rooms.get(String(message.code ?? "").toUpperCase().trim());
    if (!room) return this.error(connId, "Комната не найдена");
    if (room.phase !== "lobby") return this.error(connId, "Игра уже началась");
    if (room.players.size >= QUIZ_LIMITS.maxPlayers) return this.error(connId, "В комнате нет мест");
    this.addPlayer(room, connId, message);
    this.io.send(connId, this.lobbyPayload(room, "quiz:joined", connId));
    this.broadcastLobby(room, "quiz:lobby", connId);
  }

  addPlayer(room, connId, message) {
    room.players.set(connId, {
      id: connId,
      name: sanitizeName(message.name),
      avatar: sanitizeAvatar(message.avatar),
      score: 0,
      correct: 0,
      connected: true,
    });
    this.connToRoom.set(connId, room.code);
    room.lastActivity = this.now();
  }

  lobbyPayload(room, type, viewerId) {
    return {
      type,
      code: room.code,
      mode: room.mode,
      you: viewerId,
      hostId: room.hostId,
      phase: room.phase,
      players: this.publicPlayers(room),
    };
  }

  publicPlayers(room) {
    return [...room.players.values()].map(({ id, name, avatar, score, correct, connected }) => ({ id, name, avatar, score, correct, connected }));
  }

  broadcast(room, payloadFor, exceptId) {
    for (const player of room.players.values()) {
      if (player.connected && player.id !== exceptId) this.io.send(player.id, payloadFor(player.id));
    }
  }

  broadcastLobby(room, type, exceptId) {
    this.broadcast(room, (viewerId) => this.lobbyPayload(room, type, viewerId), exceptId);
  }

  /* ---------- Игра ---------- */

  start(connId) {
    const room = this.roomOf(connId);
    if (!room) return this.error(connId, "Вы не в комнате");
    if (room.hostId !== connId) return this.error(connId, "Начать игру может только ведущий");
    if (room.phase !== "lobby") return this.error(connId, "Игра уже идёт");
    if (room.players.size < QUIZ_LIMITS.minPlayersToStart) return this.error(connId, "Нужен хотя бы один игрок");
    room.questions = pickQuestions(QUIZ_LIMITS.questionCount, this.random);
    room.phase = "playing";
    this.nextQuestion(room);
  }

  nextQuestion(room) {
    room.index += 1;
    if (room.index >= room.questions.length) return this.finish(room);
    const question = room.questions[room.index];
    room.answers = new Map();
    room.deadline = this.now() + QUIZ_LIMITS.questionSeconds * 1000;
    room.lastActivity = this.now();
    room.phase = "playing";
    this.broadcast(room, () => ({
      type: "quiz:question",
      index: room.index,
      total: room.questions.length,
      deadline: room.deadline,
      seconds: QUIZ_LIMITS.questionSeconds,
      question: { id: question.id, skill: question.skill, prompt: question.prompt, formula: question.formula ?? null, options: question.options },
    }));
    this.setRoomTimer(room, QUIZ_LIMITS.questionSeconds * 1000, () => this.reveal(room));
  }

  answer(connId, message) {
    const room = this.roomOf(connId);
    if (!room || room.phase !== "playing") return;
    const question = room.questions[room.index];
    if (!question || message.questionIndex !== room.index) return;
    if (room.answers.has(connId)) return;
    const choice = Number(message.answerIndex);
    if (!Number.isInteger(choice) || choice < 0 || choice >= question.options.length) return;
    const remainingMs = Math.max(0, room.deadline - this.now());
    if (remainingMs <= 0) return;
    room.answers.set(connId, { choice, remainingMs });
    room.lastActivity = this.now();
    // Остальным показываем только факт ответа — выбор раскрывается вместе с правильным ответом.
    this.broadcast(room, () => ({ type: "quiz:answered", playerId: connId, answered: room.answers.size, players: this.connectedCount(room) }));
    if (room.answers.size >= this.connectedCount(room)) this.reveal(room);
  }

  connectedCount(room) {
    let count = 0;
    for (const player of room.players.values()) if (player.connected) count += 1;
    return count;
  }

  reveal(room) {
    if (room.phase !== "playing") return;
    this.clearRoomTimer(room);
    room.phase = "reveal";
    const question = room.questions[room.index];
    const results = [];
    let teamCorrect = 0;
    for (const player of room.players.values()) {
      const given = room.answers.get(player.id);
      const correct = given?.choice === question.answer;
      const points = given ? scoreAnswer({ correct, remainingMs: given.remainingMs, totalMs: QUIZ_LIMITS.questionSeconds * 1000 }) : 0;
      if (correct) {
        player.correct += 1;
        teamCorrect += 1;
      }
      if (room.mode === "blitz") player.score += points;
      results.push({ playerId: player.id, choice: given?.choice ?? null, correct, points: room.mode === "blitz" ? points : correct ? 1 : 0 });
    }
    if (room.mode === "coop") {
      // В кооперативе очки общие: верный ответ каждого приносит команде по очку.
      for (const player of room.players.values()) player.score += teamCorrect;
    }
    this.broadcast(room, () => ({
      type: "quiz:reveal",
      index: room.index,
      answer: question.answer,
      explanation: question.explanation,
      results,
      players: this.publicPlayers(room),
      teamCorrect,
    }));
    this.setRoomTimer(room, QUIZ_LIMITS.revealSeconds * 1000, () => this.nextQuestion(room));
  }

  finish(room) {
    room.phase = "finished";
    this.clearRoomTimer(room);
    const ranking = this.publicPlayers(room).sort((a, b) => b.score - a.score || b.correct - a.correct);
    this.broadcast(room, () => ({ type: "quiz:finished", mode: room.mode, total: room.questions.length, ranking }));
  }

  /* ---------- Отключения и уборка ---------- */

  disconnect(connId) {
    const room = this.roomOf(connId);
    this.connToRoom.delete(connId);
    if (!room) return;
    const player = room.players.get(connId);
    if (!player) return;

    if (room.phase === "lobby" || room.phase === "finished") {
      room.players.delete(connId);
    } else {
      // Во время игры место сохраняется: счёт игрока остаётся в таблице.
      player.connected = false;
    }

    if (this.connectedCount(room) === 0) return this.destroy(room);
    if (room.hostId === connId) {
      const next = [...room.players.values()].find((item) => item.connected);
      if (next) room.hostId = next.id;
    }
    if (room.phase === "lobby") this.broadcastLobby(room, "quiz:lobby");
    else if (room.phase === "playing" && room.answers.size >= this.connectedCount(room)) this.reveal(room);
    else this.broadcast(room, () => ({ type: "quiz:presence", players: this.publicPlayers(room), hostId: room.hostId }));
  }

  destroy(room) {
    this.clearRoomTimer(room);
    for (const player of room.players.values()) this.connToRoom.delete(player.id);
    this.rooms.delete(room.code);
  }

  /** Периодическая уборка забытых комнат. */
  sweep() {
    const limit = this.now() - QUIZ_LIMITS.roomIdleMinutes * 60_000;
    for (const room of [...this.rooms.values()]) if (room.lastActivity < limit) this.destroy(room);
  }

  roomOf(connId) {
    const code = this.connToRoom.get(connId);
    return code ? this.rooms.get(code) : undefined;
  }

  setRoomTimer(room, ms, fn) {
    this.clearRoomTimer(room);
    room.timer = this.io.setTimer(fn, ms);
  }

  clearRoomTimer(room) {
    if (room.timer != null) this.io.clearTimer(room.timer);
    room.timer = null;
  }
}
