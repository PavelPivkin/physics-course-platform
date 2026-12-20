import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { createBoardDocument, type BoardDocument } from "./scene-storage.ts";
import { GroupBoardLive, type GroupDeps, type GroupHooks, type GroupSocket } from "../../lib/boards/group-live.ts";
import type { GroupMember } from "../../lib/boards/group-protocol.ts";
import type { SavedBoard } from "../../types/boards.ts";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const initial = () => createBoardDocument([{ id: "a", kind: "block", x: 0, y: 0, color: "#ffffff" }], []);

class FakeSocket implements GroupSocket {
  static all: FakeSocket[] = [];
  readyState = 1; bufferedAmount = 0; binaryType = "blob";
  onopen: (() => void) | null = null; onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null; onerror: (() => void) | null = null;
  sent: Array<Record<string, any>> = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  readonly url: string;
  constructor(url: string) { this.url = url; FakeSocket.all.push(this); queueMicrotask(() => this.onopen?.()); }
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() { this.readyState = 3; }
  server(value: unknown) { this.onmessage?.({ data: typeof value === "string" || value instanceof ArrayBuffer ? value : JSON.stringify(value) }); }
  serverClose(code: number) { this.readyState = 3; this.onclose?.({ code }); }
  of(type: string) { return this.sent.filter((message) => message.type === type); }
}

const member = (slot: number, userId: string, extra: Partial<GroupMember> = {}): GroupMember => ({
  slot, userId, name: userId, role: "student", boardRole: "editor", moderator: false, avatar: {}, voice: "off", online: true, ...extra,
});

function setup(options: { visible?: () => boolean; storage?: Map<string, string> } = {}) {
  FakeSocket.all = [];
  const storage = options.storage ?? new Map<string, string>();
  const base = initial();
  const log = { rendered: [] as BoardDocument[], status: "", notices: [] as string[], ended: [] as Array<{ code: number; retry: boolean }>, ephemeral: [] as Array<[number, unknown]>, roster: [] as GroupMember[][], busy: false };
  let shown = base;
  let clock = 1_000_000;
  const hooks: GroupHooks = {
    capture: () => shown,
    render: (doc) => { shown = structuredClone(doc); log.rendered.push(shown); },
    status: (text) => { log.status = text; },
    busy: () => log.busy,
    notice: (text) => log.notices.push(text),
    ended: (end) => log.ended.push(end),
    ephemeral: (slot, message) => log.ephemeral.push([slot, message]),
    roster: (members) => log.roster.push(members),
  };
  const deps: GroupDeps = {
    createSocket: (url) => new FakeSocket(url),
    storage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => { storage.set(key, value); }, removeItem: (key) => { storage.delete(key); }, get length() { return storage.size; }, key: (index) => [...storage.keys()][index] ?? null },
    now: () => clock, visible: options.visible ?? (() => true), recentlyActive: () => true, random: () => 0.5,
  };
  const api = { base: "https://example.test", boardLiveTicket: async () => ({ ticket: "one-use", iceServers: [] }) };
  const board: SavedBoard = { id: "board", ownerId: "owner", role: "editor", title: "Group", taskId: null, taskRevision: null, document: base, revision: 1, updatedAt: "" };
  const client = new GroupBoardLive(api, board, "me", hooks, deps);
  const joinMessage = (extra: Record<string, unknown> = {}) => ({
    type: "joined", epoch: "e1", you: { slot: 1, userId: "me" }, roster: [member(0, "teacher", { moderator: true, boardRole: "owner", role: "teacher" }), member(1, "me")],
    limits: { maxMembers: 8 }, state: { type: "state", serverNow: clock, locked: false, orphanUntil: null, orphanGraceUntil: null, endsAt: clock + 3600_000 },
    snapshot: { document: base, revision: 1, seq: 0, durable: 0, receipts: [] }, ...extra,
  });
  async function join(extra: Record<string, unknown> = {}) {
    await client.connect();
    await sleep(5);
    const ws = FakeSocket.all.at(-1)!;
    ws.server(joinMessage(extra));
    await sleep(5);
    return ws;
  }
  const edit = (change: (doc: BoardDocument) => void) => { const next = structuredClone(shown); change(next); client.queue(next); shown = next; };
  return { client, log, storage, base, join, edit, advance: (ms: number) => { clock += ms; }, get shown() { return shown; }, setShown: (doc: BoardDocument) => { shown = doc; } };
}

test("group client: join, optimistic edit, ack without re-render, remote op renders, held until durable", async (t) => {
  const { client, log, join, edit } = setup();
  t.after(() => client.dispose());
  const ws = await join();
  assert.equal(ws.url, "wss://example.test/api/boards/live?mode=group");
  assert.deepEqual(ws.of("join").map((message) => message.resume), [undefined]);
  assert.equal(client.editable(), true); assert.equal(client.slot, 1);

  edit((doc) => { doc.objects[0].x = 5; });
  const [proposal] = ws.of("propose"); assert.ok(proposal);
  assert.equal(proposal.patch[0].fields[0].after, 5);
  const renders = log.rendered.length;
  ws.server({ type: "committed", opId: proposal.opId, authorId: "me", patch: proposal.patch, seq: 1 });
  await sleep(80);
  assert.equal(log.rendered.length, renders, "подтверждение своей правки в том же виде не перерисовывает доску");
  assert.match(log.status, /сохраняется/);

  ws.server({ type: "committed", opId: "other", authorId: "teacher", patch: [{ collection: "objects", id: "a", kind: "update", fields: [{ path: ["y"], before: 0, after: 9 }] }], seq: 2 });
  await sleep(80);
  assert.equal(log.rendered.at(-1)!.objects[0].y, 9); assert.equal(log.rendered.at(-1)!.objects[0].x, 5);

  assert.ok(client.recovery, "подтверждённая, но не записанная в БД правка хранится на клиенте");
  ws.server({ type: "durable", seq: 2 });
  await sleep(10);
  assert.equal(client.recovery, null); assert.match(log.status, /всё сохранено/);
});

test("group client: noop and rejected edits roll back local state; busy gestures postpone remote edits", async (t) => {
  const { client, log, join, edit } = setup();
  t.after(() => client.dispose());
  const ws = await join();
  edit((doc) => { doc.objects[0].x = 3; });
  const op = ws.of("propose")[0];
  ws.server({ type: "noop", opId: op.opId });
  await sleep(80);
  assert.equal(log.rendered.at(-1)!.objects[0].x, 0, "правка без эффекта откатывается у автора");

  edit((doc) => { doc.objects[0].y = 4; });
  const second = ws.of("propose")[1];
  ws.server({ type: "rejected", opId: second.opId, message: "Доска доступна только для просмотра" });
  await sleep(80);
  assert.equal(log.rendered.at(-1)!.objects[0].y, 0); assert.deepEqual(log.notices, ["Доска доступна только для просмотра"]);

  log.busy = true; const count = log.rendered.length;
  ws.server({ type: "committed", opId: "r1", authorId: "teacher", patch: [{ collection: "objects", id: "a", kind: "update", fields: [{ path: ["x"], before: 0, after: 1 }] }], seq: 1 });
  ws.server({ type: "committed", opId: "r2", authorId: "teacher", patch: [{ collection: "objects", id: "a", kind: "update", fields: [{ path: ["x"], before: 1, after: 2 }] }], seq: 2 });
  await sleep(120);
  assert.equal(log.rendered.length, count, "во время жеста доска не перерисовывается");
  log.busy = false; await sleep(120);
  assert.equal(log.rendered.length, count + 1, "после жеста все накопленные правки применяются одной перерисовкой");
  assert.equal(log.rendered.at(-1)!.objects[0].x, 2);
});

test("group client: reconnect resumes with epoch and seq; replayed ops arrive in order", async (t) => {
  const { client, log, join } = setup();
  t.after(() => client.dispose());
  const first = await join();
  first.server({ type: "committed", opId: "r1", authorId: "teacher", patch: [{ collection: "objects", id: "b", kind: "add", value: { id: "b", kind: "block", color: "#ffffff", x: 1, y: 1 } }], seq: 1 });
  await sleep(80);
  first.serverClose(1006);
  assert.equal(client.active, false);
  await client.connect(true); await sleep(5);
  const second = FakeSocket.all.at(-1)!;
  assert.deepEqual(second.of("join")[0].resume, { epoch: "e1", seq: 1 });
  second.server({ ...({ type: "joined", epoch: "e1", you: { slot: 1, userId: "me" }, roster: [member(1, "me")], state: { type: "state", serverNow: 1, locked: false }, replay: 1, seq: 2, durable: 0 }) });
  second.server({ type: "committed", opId: "r2", authorId: "teacher", patch: [{ collection: "objects", id: "c", kind: "add", value: { id: "c", kind: "block", color: "#ffffff", x: 2, y: 2 } }], seq: 2 });
  await sleep(80);
  assert.deepEqual(log.rendered.at(-1)!.objects.map((object) => object.id), ["a", "b", "c"]);
  assert.equal(client.editable(), true);
});

test("group client: after a server restart (new epoch) unsaved own edits are re-proposed on the fresh snapshot", async (t) => {
  const { client, join, edit, base } = setup();
  t.after(() => client.dispose());
  const first = await join();
  edit((doc) => { doc.objects[0].x = 7; });
  const op = first.of("propose")[0];
  first.server({ type: "committed", opId: op.opId, authorId: "me", patch: op.patch, seq: 1 });
  await sleep(80);
  // Сервер упал до записи в БД: новая комната не знает правку, а у клиента она осталась «на удержании».
  first.serverClose(1006);
  await client.connect(true); await sleep(5);
  const second = FakeSocket.all.at(-1)!;
  second.server({ type: "joined", epoch: "e2", you: { slot: 1, userId: "me" }, roster: [member(1, "me")], state: { type: "state", serverNow: 1, locked: false }, snapshot: { document: base, revision: 2, seq: 0, durable: 0, receipts: [] } });
  await sleep(20);
  assert.equal(second.of("join")[0].resume.epoch, "e1");
  const again = second.of("propose");
  assert.equal(again.length, 1); assert.equal(again[0].opId, op.opId, "та же идемпотентная операция");
  second.server({ type: "committed", opId: op.opId, authorId: "me", patch: again[0].patch, seq: 1 });
  second.server({ type: "durable", seq: 1 });
  await sleep(80);
  assert.equal(client.recovery, null);
});

test("group client: idle, kicked and takeover endings never auto-reconnect; restart and network loss do (visible tab only)", async (t) => {
  for (const [code, retries] of [[4001, false], [4003, false], [4005, false], [4002, false], [4004, true]] as const) {
    let visible = true;
    const { client, log, join } = setup({ visible: () => visible });
    const ws = await join();
    ws.server({ type: "ended", message: "конец", code });
    ws.serverClose(code);
    await sleep(10);
    assert.equal(log.ended.at(-1)?.retry, retries, `код ${code}`);
    assert.equal(client.needsManualConnect, !retries, `код ${code}`);
    client.dispose(); void visible;
  }
  // Скрытая вкладка при обрыве сети не оживает сама.
  let visible = false;
  const { client, join } = setup({ visible: () => visible });
  t.after(() => client.dispose());
  const ws = await join();
  ws.serverClose(1006);
  assert.equal(client.needsManualConnect, false, "ожидается автоповтор");
  client.dispose();
});

test("group client: gzip snapshot frame, ephemeral throttling and own-slot filtering, viewer cannot edit", async (t) => {
  const { client, log, join, base } = setup();
  t.after(() => client.dispose());
  const big = structuredClone(base);
  for (let index = 0; index < 5; index++) big.objects.push({ id: `o${index}`, kind: "block", color: "#ffffff", x: index, y: 0 });
  await client.connect(); await sleep(5);
  const ws = FakeSocket.all.at(-1)!;
  ws.server({ type: "joined", epoch: "e1", you: { slot: 2, userId: "me" }, roster: [member(2, "me")], state: { type: "state", serverNow: 1, locked: false }, snapshotFrame: true });
  assert.equal(client.editable(), false, "до снимка редактировать нельзя");
  const zipped = gzipSync(JSON.stringify({ document: big, revision: 3, seq: 4, durable: 4, receipts: [] }));
  ws.server(zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength));
  await sleep(100);
  assert.equal(client.editable(), true);
  assert.equal(log.rendered.at(-1)!.objects.length, 6);

  assert.equal(client.sendEphemeral({ k: "cur", x: 1, y: 1, d: 0, s: 0 }), true);
  assert.equal(client.sendEphemeral({ k: "cur", x: 2, y: 2, d: 0, s: 0 }), false, "слишком часто");
  assert.equal(client.sendEphemeral({ k: "cur", x: 3, y: 3, d: 1, s: 1 }, true), true, "начало штриха отправляется сразу");
  ws.bufferedAmount = 1_000_000;
  assert.equal(client.sendEphemeral({ k: "ink", pts: [1, 2, 0.5], from: 0 }), false, "медленная сеть: кадр отбрасывается");
  ws.server({ type: "eph", items: [[2, { k: "cur", x: 1, y: 1, d: 0, s: 0 }], [5, { k: "cur", x: 7, y: 7, d: 0, s: 0 }]] });
  await sleep(10);
  assert.deepEqual(log.ephemeral.map(([slot]) => slot), [5], "собственный слот игнорируется");

  // Понижение до зрителя по roster: правки больше не принимаются.
  ws.server({ type: "roster", members: [member(2, "me", { boardRole: "viewer" })] });
  await sleep(10);
  assert.equal(client.editable(), false);
  void join;
});

test("group client: gaps in numbering request a snapshot instead of failing; lock makes students read-only", async (t) => {
  const { client, join, log } = setup();
  t.after(() => client.dispose());
  const ws = await join();
  ws.server({ type: "committed", opId: "far", authorId: "teacher", patch: [], seq: 9 });
  await sleep(80);
  assert.equal(ws.of("sync").length, 1); assert.equal(client.editable(), false, "до снимка правки не уходят");
  ws.server(Object.assign({}, { type: "joined", epoch: "e1", you: { slot: 1, userId: "me" }, roster: [member(1, "me")], state: { type: "state", serverNow: 1, locked: false }, snapshot: { document: initial(), revision: 5, seq: 9, durable: 9, receipts: [] } }));
  await sleep(20);
  assert.equal(client.editable(), true);
  ws.server({ type: "lock", locked: true });
  await sleep(10);
  assert.equal(client.editable(), false); assert.match(log.status, /редактирует преподаватель/);
});

test("group client: draft survives a reload and is re-proposed", async (t) => {
  const storage = new Map<string, string>();
  const one = setup({ storage });
  const ws = await one.join();
  one.edit((doc) => { doc.objects[0].x = 11; });
  assert.equal(ws.of("propose").length, 1);
  one.client.dispose();
  assert.ok([...storage.keys()].some((key) => key.startsWith("physics-board-group:me:board")), "черновик сохранён в браузере");
  const two = setup({ storage });
  t.after(() => two.client.dispose());
  const ws2 = await two.join();
  await sleep(20);
  assert.equal(ws2.of("propose").length, 1, "после перезагрузки неподтверждённая правка уходит снова");
  assert.equal(ws2.of("propose")[0].patch[0].fields[0].after, 11);
});
