import assert from "node:assert/strict";
import test from "node:test";
import { buildLiveRoomUrl, resolveBoardSignalUrl } from "./board-signal-url.ts";

test("берёт адрес signaling из старой ссылки, затем из сборки, затем с localhost", () => {
  assert.equal(resolveBoardSignalUrl({
    configured: "wss://api.example.test/signal",
    pageSignal: "wss://legacy.example.test/signal",
    hostname: "yasamreshu.online",
  }), "wss://legacy.example.test/signal");
  assert.equal(resolveBoardSignalUrl({
    configured: "wss://api.example.test/signal",
    pageSignal: "ftp://not-a-socket",
    hostname: "yasamreshu.online",
  }), "wss://api.example.test/signal");
  assert.equal(resolveBoardSignalUrl({
    configured: "wss://api.example.test/signal",
    hostname: "localhost",
  }), "wss://api.example.test/signal");
  assert.equal(resolveBoardSignalUrl({
    hostname: "127.0.0.1",
  }), "ws://127.0.0.1:8787");
  assert.equal(resolveBoardSignalUrl({
    hostname: "yasamreshu.online",
  }), "");
});

test("ссылка комнаты содержит только идентификатор и сбрасывает live и signal", () => {
  const url = new URL(buildLiveRoomUrl(
    "https://yasamreshu.online/canvas/?live=1&signal=wss://old.example/signal#access=secret",
    "room42",
  ));
  assert.equal(url.origin, "https://yasamreshu.online");
  assert.equal(url.pathname, "/canvas/");
  assert.equal(url.hash, "");
  assert.equal([...url.searchParams.keys()].join(","), "room");
  assert.equal(url.searchParams.get("room"), "room42");
});
