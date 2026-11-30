import assert from "node:assert/strict";
import test from "node:test";
import { questionBank } from "../src/data/questionBank.ts";
import { QUIZ_LIMITS, QuizHub, sanitizeAvatar, sanitizeName, scoreAnswer } from "./quiz-hub.mjs";

/** Хаб с ручными часами и таймерами и журналом отправленных сообщений. */
function createHarness() {
  let time = 1_000_000;
  let nextHandle = 1;
  const timers = new Map();
  const outbox = new Map();
  const hub = new QuizHub({
    now: () => time,
    random: (() => {
      let seed = 7;
      return () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
    })(),
    send: (connId, payload) => {
      if (!outbox.has(connId)) outbox.set(connId, []);
      outbox.get(connId).push(payload);
    },
    setTimer: (fn, ms) => {
      const handle = nextHandle++;
      timers.set(handle, { fn, at: time + ms });
      return handle;
    },
    clearTimer: (handle) => timers.delete(handle),
  });
  const advance = (ms) => {
    const target = time + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      time = due[1].at;
      timers.delete(due[0]);
      due[1].fn();
    }
    time = target;
  };
  const last = (connId, type) => [...(outbox.get(connId) ?? [])].reverse().find((item) => item.type === type);
  const all = (connId, type) => (outbox.get(connId) ?? []).filter((item) => item.type === type);
  return { hub, advance, last, all, timers, outbox };
}

const byId = new Map(questionBank.map((question) => [question.id, question]));

test("санитайзеры: имя и аватар очищаются от мусора", () => {
  assert.equal(sanitizeName("  <b>Анна</b>\n  Ёлкина  "), "bАнна/b Ёлкина");
  assert.equal(sanitizeName(""), "Игрок");
  assert.equal(sanitizeName("я".repeat(100)).length, 24);
  assert.deepEqual(sanitizeAvatar({ hairStyle: "hair-2", outfit: "<script>", evil: "x", skinTone: 5 }), { hairStyle: "hair-2" });
  assert.deepEqual(sanitizeAvatar(null), {});
});

test("очки: неверный — 0, чем быстрее верный, тем больше", () => {
  assert.equal(scoreAnswer({ correct: false, remainingMs: 20000, totalMs: 20000 }), 0);
  assert.equal(scoreAnswer({ correct: true, remainingMs: 0, totalMs: 20000 }), QUIZ_LIMITS.basePoints);
  assert.equal(scoreAnswer({ correct: true, remainingMs: 20000, totalMs: 20000 }), QUIZ_LIMITS.basePoints + QUIZ_LIMITS.speedBonus);
  assert.ok(scoreAnswer({ correct: true, remainingMs: 15000, totalMs: 20000 }) > scoreAnswer({ correct: true, remainingMs: 5000, totalMs: 20000 }));
});

test("лобби: создание, вход по коду, лимиты и ошибки", () => {
  const { hub, last } = createHarness();
  hub.handle("host", { type: "quiz:create", mode: "blitz", name: "Учитель", avatar: { hairStyle: "hair-1" } });
  const created = last("host", "quiz:joined");
  assert.match(created.code, /^[A-Z]{5}$/);
  assert.equal(created.hostId, "host");
  assert.equal(created.players.length, 1);

  hub.handle("anna", { type: "quiz:join", code: created.code.toLowerCase(), name: "Анна" });
  assert.equal(last("anna", "quiz:joined").players.length, 2);
  assert.equal(last("host", "quiz:lobby").players.length, 2, "ведущий видит нового игрока в лобби");

  hub.handle("zed", { type: "quiz:join", code: "ZZZZZ", name: "Зед" });
  assert.equal(last("zed", "quiz:error").message, "Комната не найдена");
  hub.handle("anna", { type: "quiz:create" });
  assert.equal(last("anna", "quiz:error").message, "Вы уже в комнате");
  hub.handle("anna", { type: "quiz:start" });
  assert.equal(last("anna", "quiz:error").message, "Начать игру может только ведущий");

  for (let index = 0; index < QUIZ_LIMITS.maxPlayers; index += 1) hub.handle(`p${index}`, { type: "quiz:join", code: created.code, name: `P${index}` });
  assert.equal(last(`p${QUIZ_LIMITS.maxPlayers - 1}`, "quiz:error").message, "В комнате нет мест");
});

test("блиц: вопрос не раскрывает ответ, быстрый верный получает больше, раунд закрывается, когда ответили все", () => {
  const { hub, advance, last, all } = createHarness();
  hub.handle("host", { type: "quiz:create", mode: "blitz", name: "Учитель" });
  const code = last("host", "quiz:joined").code;
  hub.handle("anna", { type: "quiz:join", code, name: "Анна" });
  hub.handle("host", { type: "quiz:start" });

  const question = last("anna", "quiz:question");
  assert.equal(question.index, 0);
  assert.equal(question.total, QUIZ_LIMITS.questionCount);
  assert.ok(!("answer" in question.question), "правильный ответ клиенту не отправляется");
  assert.ok(!("explanation" in question.question));
  const real = byId.get(question.question.id);

  hub.handle("host", { type: "quiz:answer", questionIndex: 0, answerIndex: real.answer });
  assert.equal(last("anna", "quiz:answered").answered, 1);
  assert.equal(all("anna", "quiz:reveal").length, 0, "раунд ещё идёт");
  advance(5000);
  hub.handle("anna", { type: "quiz:answer", questionIndex: 0, answerIndex: real.answer });
  // Повторный ответ игнорируется.
  hub.handle("anna", { type: "quiz:answer", questionIndex: 0, answerIndex: (real.answer + 1) % real.options.length });

  const reveal = last("host", "quiz:reveal");
  assert.ok(reveal, "ответили все — раунд раскрыт сразу");
  assert.equal(reveal.answer, real.answer);
  assert.ok(reveal.explanation);
  const hostResult = reveal.results.find((item) => item.playerId === "host");
  const annaResult = reveal.results.find((item) => item.playerId === "anna");
  assert.ok(hostResult.points > annaResult.points, "быстрый ответ дороже");
  assert.equal(annaResult.correct, true);

  advance(QUIZ_LIMITS.revealSeconds * 1000);
  assert.equal(last("anna", "quiz:question").index, 1, "после паузы идёт следующий вопрос");
});

test("тайм-аут: неответившие получают 0, игра идёт дальше сама и завершается рейтингом", () => {
  const { hub, advance, last } = createHarness();
  hub.handle("host", { type: "quiz:create", mode: "blitz", name: "Учитель" });
  const code = last("host", "quiz:joined").code;
  hub.handle("anna", { type: "quiz:join", code, name: "Анна" });
  hub.handle("host", { type: "quiz:start" });

  const step = (QUIZ_LIMITS.questionSeconds + QUIZ_LIMITS.revealSeconds) * 1000;
  // Анна всегда отвечает верно сразу, ведущий молчит.
  for (let index = 0; index < QUIZ_LIMITS.questionCount; index += 1) {
    const question = last("anna", "quiz:question");
    assert.equal(question.index, index);
    hub.handle("anna", { type: "quiz:answer", questionIndex: index, answerIndex: byId.get(question.question.id).answer });
    advance(step);
  }
  const finished = last("host", "quiz:finished");
  assert.ok(finished);
  assert.equal(finished.ranking[0].name, "Анна");
  assert.equal(finished.ranking[0].correct, QUIZ_LIMITS.questionCount);
  assert.equal(finished.ranking[1].score, 0);
});

test("ответы с чужим индексом вопроса, вне диапазона и после времени не принимаются", () => {
  const { hub, advance, last, all } = createHarness();
  hub.handle("host", { type: "quiz:create", mode: "blitz", name: "У" });
  hub.handle("anna", { type: "quiz:join", code: last("host", "quiz:joined").code, name: "А" });
  hub.handle("host", { type: "quiz:start" });
  hub.handle("anna", { type: "quiz:answer", questionIndex: 3, answerIndex: 0 });
  hub.handle("anna", { type: "quiz:answer", questionIndex: 0, answerIndex: 99 });
  hub.handle("anna", { type: "quiz:answer", questionIndex: 0, answerIndex: -1 });
  hub.handle("anna", { type: "quiz:answer", questionIndex: 0, answerIndex: "a" });
  assert.equal(all("host", "quiz:answered").length, 0);
  advance(QUIZ_LIMITS.questionSeconds * 1000 + 1);
  hub.handle("anna", { type: "quiz:answer", questionIndex: 0, answerIndex: 0 });
  assert.equal(all("host", "quiz:answered").length, 0);
});

test("кооператив: очки общие, верный ответ каждого приносит команде очко", () => {
  const { hub, last } = createHarness();
  hub.handle("host", { type: "quiz:create", mode: "coop", name: "У" });
  hub.handle("anna", { type: "quiz:join", code: last("host", "quiz:joined").code, name: "А" });
  hub.handle("host", { type: "quiz:start" });
  const real = byId.get(last("host", "quiz:question").question.id);
  hub.handle("host", { type: "quiz:answer", questionIndex: 0, answerIndex: real.answer });
  hub.handle("anna", { type: "quiz:answer", questionIndex: 0, answerIndex: real.answer });
  const reveal = last("host", "quiz:reveal");
  assert.equal(reveal.teamCorrect, 2);
  assert.ok(reveal.players.every((player) => player.score === 2), "у всех одинаковый командный счёт");
});

test("отключения: ведущий передаётся другому, пустая комната удаляется, игра не зависает", () => {
  const { hub, last, timers } = createHarness();
  hub.handle("host", { type: "quiz:create", mode: "blitz", name: "У" });
  const code = last("host", "quiz:joined").code;
  hub.handle("anna", { type: "quiz:join", code, name: "А" });
  hub.handle("boris", { type: "quiz:join", code, name: "Б" });

  hub.disconnect("host");
  assert.equal(last("anna", "quiz:lobby").hostId, "anna", "ведущий переходит следующему игроку");
  assert.equal(last("anna", "quiz:lobby").players.length, 2);

  hub.handle("anna", { type: "quiz:start" });
  const real = byId.get(last("anna", "quiz:question").question.id);
  hub.handle("anna", { type: "quiz:answer", questionIndex: 0, answerIndex: real.answer });
  hub.disconnect("boris");
  assert.ok(last("anna", "quiz:reveal"), "вышел последний неответивший — раунд закрывается");

  hub.disconnect("anna");
  assert.equal(hub.rooms.size, 0);
  assert.equal(timers.size, 0, "таймеры очищены");
});

test("старт без прав и повторный старт запрещены; подбор вопросов без диаграмм", () => {
  const { hub, last } = createHarness();
  hub.handle("host", { type: "quiz:create", mode: "blitz", name: "У" });
  hub.handle("host", { type: "quiz:start" });
  const seen = new Set();
  const question = last("host", "quiz:question");
  seen.add(question.question.id);
  assert.ok(!byId.get(question.question.id).visual, "вопросы, зависящие от рисунка, в комнаты не попадают");
  hub.handle("host", { type: "quiz:start" });
  assert.equal(last("host", "quiz:error").message, "Игра уже идёт");
  hub.handle("late", { type: "quiz:join", code: last("host", "quiz:question") && [...hub.rooms.keys()][0], name: "Поздний" });
  assert.equal(last("late", "quiz:error").message, "Игра уже началась");
});

test("sweep удаляет забытые комнаты", () => {
  const { hub, advance, last } = createHarness();
  hub.handle("host", { type: "quiz:create", mode: "blitz", name: "У" });
  assert.equal(hub.rooms.size, 1);
  advance((QUIZ_LIMITS.roomIdleMinutes + 1) * 60_000);
  hub.sweep();
  assert.equal(hub.rooms.size, 0);
  assert.equal(last("host", "quiz:error"), undefined);
});
