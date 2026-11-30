import assert from "node:assert/strict";
import test from "node:test";
import { BoardPresence, sanitizePresenceAvatar, sanitizePresenceName, type PresenceParticipant } from "./board-presence.ts";
import { createSpeakingDetector, rmsLevel } from "./speaker-detector.ts";

function setup() {
  const sent: Array<Record<string, unknown>> = [];
  const published: PresenceParticipant[][] = [];
  const presence = new BoardPresence({
    send: (message) => {
      sent.push(message);
      return true;
    },
    emit: (participants) => published.push(participants),
    profile: () => ({ name: "Учитель", avatar: { hairStyle: "hair-1" } }),
  });
  return { presence, sent, published, lastList: () => published[published.length - 1] };
}

test("без сессии участников нет; ожидание показывает только себя", () => {
  const { presence, lastList } = setup();
  assert.deepEqual(presence.participants(), []);
  presence.setSessionActive(true);
  assert.equal(lastList().length, 1);
  assert.equal(lastList()[0].id, "local");
  presence.setSessionActive(false);
  assert.deepEqual(lastList(), []);
});

test("при открытии канала отправляем представление; чужое представление получает ответ", () => {
  const { presence, sent, lastList } = setup();
  presence.channelOpened();
  assert.equal(sent[0].type, "presence");
  assert.equal(sent[0].hello, true);
  assert.equal(sent[0].name, "Учитель");

  const handled = presence.handleMessage({ type: "presence", hello: true, name: "Анна", avatar: { hairStyle: "hair-3" }, speaking: false });
  assert.equal(handled, true);
  assert.equal(lastList().length, 2);
  assert.equal(lastList()[1].name, "Анна");
  assert.equal(sent.length, 2, "на представление отвечаем своим");
  assert.equal(sent[1].hello, false, "ответ уже не приветствие, поэтому цикла нет");
  assert.equal(presence.handleMessage({ type: "cursor" }), false);
});

test("подсветка говорящего передаётся собеседнику и обновляется в списке", () => {
  const { presence, sent, lastList } = setup();
  presence.channelOpened();
  presence.handleMessage({ type: "presence", name: "Анна", speaking: false });
  sent.length = 0;

  presence.setLocalSpeaking(true);
  assert.equal(sent[0].speaking, true);
  assert.equal(lastList().find((item) => item.id === "local")?.speaking, true);
  presence.setLocalSpeaking(true);
  assert.equal(sent.length, 1, "повторное значение не рассылается");

  presence.handleMessage({ type: "presence", name: "Анна", speaking: true });
  assert.equal(lastList().find((item) => item.id === "remote")?.speaking, true);
  presence.handleMessage({ type: "presence", name: "Анна", speaking: "yes" });
  assert.equal(lastList().find((item) => item.id === "remote")?.speaking, false, "только настоящий true считается речью");
});

test("выход собеседника убирает его с доски", () => {
  const { presence, lastList } = setup();
  presence.channelOpened();
  presence.handleMessage({ type: "presence", name: "Анна" });
  presence.peerLeft();
  assert.equal(lastList().length, 1);
});

test("чужие имя и аватар очищаются", () => {
  assert.equal(sanitizePresenceName("<img src=x>Аня"), "img src=xАня");
  assert.equal(sanitizePresenceName(undefined), "Участник");
  assert.deepEqual(sanitizePresenceAvatar({ outfit: "javascript:alert(1)", hairStyle: "ok-1", companion: 7 }), { hairStyle: "ok-1" });
  const { presence, lastList } = setup();
  presence.channelOpened();
  presence.handleMessage({ type: "presence", name: "x".repeat(200), avatar: { hairStyle: "a".repeat(80) } });
  assert.equal(lastList()[1].name.length, 24);
  assert.deepEqual(lastList()[1].avatar, {});
});

test("детектор речи: гистерезис и удержание подсветки", () => {
  const detector = createSpeakingDetector({ onLevel: 0.05, offLevel: 0.03, holdMs: 400 });
  assert.equal(detector.update(0.01, 0), false);
  assert.equal(detector.update(0.08, 100), true);
  assert.equal(detector.update(0.04, 200), true, "между порогами не мерцаем");
  assert.equal(detector.update(0.01, 400), true, "пауза короче удержания");
  assert.equal(detector.update(0.01, 800), false, "после удержания гасим");
  detector.update(0.2, 900);
  detector.reset();
  assert.equal(detector.update(0.01, 901), false);
});

test("громкость: тишина = 0, громкий сигнал заметно больше", () => {
  assert.equal(rmsLevel([]), 0);
  assert.equal(rmsLevel(new Uint8Array(100).fill(128)), 0);
  const loud = Uint8Array.from({ length: 100 }, (_, index) => (index % 2 ? 228 : 28));
  assert.ok(rmsLevel(loud) > 0.7);
});
