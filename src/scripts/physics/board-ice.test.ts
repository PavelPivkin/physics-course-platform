import assert from "node:assert/strict";
import test from "node:test";
import { FALLBACK_ICE_SERVERS, fetchIceServers, hasRelayServer } from "../../lib/boards/ice.ts";

const reply = (body: unknown, ok = true) => (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;

test("fetchIceServers: берёт серверы API и отбрасывает некорректные записи", async () => {
  const good = [{ urls: "stun:a.test:3478" }, { urls: ["turn:a.test:3478?transport=tcp"], username: "u", credential: "c" }];
  const servers = await fetchIceServers("https://api.test/", reply({ iceServers: [...good, { urls: "http://evil.test" }, { urls: "turn:a.test:3478" }, null] }));
  assert.deepEqual(servers, good);
  assert.equal(hasRelayServer(servers), true);
  assert.equal(hasRelayServer(FALLBACK_ICE_SERVERS), false);
});

test("fetchIceServers: при ошибке сети, ответе не 200 или без API возвращает запасной STUN", async () => {
  assert.deepEqual(await fetchIceServers("https://api.test", reply({}, false)), FALLBACK_ICE_SERVERS);
  assert.deepEqual(await fetchIceServers("https://api.test", reply({ iceServers: [] })), FALLBACK_ICE_SERVERS);
  assert.deepEqual(await fetchIceServers("https://api.test", (async () => { throw new Error("down"); }) as unknown as typeof fetch), FALLBACK_ICE_SERVERS);
  assert.deepEqual(await fetchIceServers(null), FALLBACK_ICE_SERVERS);
});
