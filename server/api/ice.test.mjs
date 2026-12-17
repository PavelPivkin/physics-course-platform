import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { buildIceServers, createIceLimiter, loadIceConfig } from "./ice.mjs";

test("без TURN отдаётся только STUN, по умолчанию Google", () => {
  const ice = loadIceConfig({});
  assert.deepEqual(buildIceServers(ice), [{ urls: "stun:stun.l.google.com:19302" }]);
});

test("TURN с секретом: краткоживущие логин и пароль по схеме coturn use-auth-secret", () => {
  const ice = loadIceConfig({
    BOARD_STUN_URL: "stun:a.test:3478, stun:b.test:19302",
    BOARD_TURN_URL: "turn:a.test:3478?transport=udp, turn:a.test:3478?transport=tcp,turns:a.test:5349?transport=tcp",
    BOARD_TURN_SECRET: "s3cret",
    BOARD_TURN_TTL_SECONDS: "600",
  });
  const now = 1_800_000_000_000;
  const [stun, turn] = buildIceServers(ice, "user-1/../x", now);
  assert.deepEqual(stun.urls, ["stun:a.test:3478", "stun:b.test:19302"]);
  assert.deepEqual(turn.urls, ["turn:a.test:3478?transport=udp", "turn:a.test:3478?transport=tcp", "turns:a.test:5349?transport=tcp"]);
  assert.equal(turn.username, "1800000600:user-1x");
  assert.equal(turn.credential, createHmac("sha1", "s3cret").update(turn.username).digest("base64"));
  assert.doesNotMatch(JSON.stringify(turn), /s3cret/);
});

test("запасной вариант: постоянная пара логин/пароль; без пары конфигурация отклоняется", () => {
  const ice = loadIceConfig({ BOARD_TURN_URL: "turn:a.test:3478", BOARD_TURN_USERNAME: "u", BOARD_TURN_CREDENTIAL: "p" });
  assert.deepEqual(buildIceServers(ice)[1], { urls: ["turn:a.test:3478"], username: "u", credential: "p" });
  assert.throws(() => loadIceConfig({ BOARD_TURN_URL: "turn:a.test:3478" }), /BOARD_TURN_SECRET/);
});

test("лимитер ограничивает частоту по адресу и забывает старые окна", () => {
  const allow = createIceLimiter(2, 1000);
  assert.equal(allow("a", 0), true);
  assert.equal(allow("a", 1), true);
  assert.equal(allow("a", 2), false);
  assert.equal(allow("b", 2), true);
  assert.equal(allow("a", 1500), true);
});
