import { randomUUID } from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import { QuizHub } from "./quiz-hub.mjs";

const port = Number(process.env.PORT || 8787);
const rooms = new Map();
const sockets = new Map();

// Один процесс обслуживает и P2P-сигналинг доски (две стороны), и многопользовательские квиз-комнаты.
const server = new WebSocketServer({ port, maxPayload: 64 * 1024 });

const hub = new QuizHub({
  send: (connId, payload) => send(sockets.get(connId), payload),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle),
});
setInterval(() => hub.sweep(), 5 * 60_000).unref();

const RATE_WINDOW_MS = 10_000;
const RATE_MAX_MESSAGES = 120;

function allowMessage(socket) {
  const now = Date.now();
  if (now - socket.windowStart > RATE_WINDOW_MS) {
    socket.windowStart = now;
    socket.windowCount = 0;
  }
  socket.windowCount += 1;
  return socket.windowCount <= RATE_MAX_MESSAGES;
}

function send(socket, payload) {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
}

function broadcastRoom(roomId, payload, except) {
  const room = rooms.get(roomId);
  if (!room) return;
  for (const client of room.clients) {
    if (client !== except) send(client, payload);
  }
}

function leave(socket) {
  const roomId = socket.roomId;
  if (!roomId) return;
  const room = rooms.get(roomId);
  if (!room) return;
  room.clients.delete(socket);
  broadcastRoom(roomId, { type: "peer-left" }, socket);
  if (room.clients.size === 0) rooms.delete(roomId);
}

function dropConnection(socket) {
  leave(socket);
  hub.disconnect(socket.connId);
  sockets.delete(socket.connId);
}

server.on("connection", (socket) => {
  socket.connId = randomUUID();
  socket.windowStart = Date.now();
  socket.windowCount = 0;
  sockets.set(socket.connId, socket);

  socket.on("message", (raw) => {
    if (!allowMessage(socket)) {
      send(socket, { type: "error", message: "Слишком много сообщений" });
      return;
    }
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      send(socket, { type: "error", message: "Некорректное сообщение" });
      return;
    }

    if (typeof message?.type === "string" && message.type.startsWith("quiz:")) {
      hub.handle(socket.connId, message);
      return;
    }

    if (message.type === "join") {
      const roomId = String(message.room || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
      if (!roomId) {
        send(socket, { type: "error", message: "Не указана комната" });
        return;
      }

      const room = rooms.get(roomId) || { clients: new Set() };
      if (room.clients.size >= 2) {
        send(socket, { type: "error", message: "В комнате уже два участника" });
        return;
      }

      leave(socket);
      socket.roomId = roomId;
      room.clients.add(socket);
      rooms.set(roomId, room);

      const role = room.clients.size === 1 ? "host" : "guest";
      socket.role = role;
      send(socket, { type: "joined", room: roomId, role });

      if (room.clients.size === 2) {
        for (const client of room.clients) send(client, { type: "ready", role: client.role });
      }
      return;
    }

    if (message.type === "signal" && socket.roomId) {
      broadcastRoom(socket.roomId, { type: "signal", data: message.data }, socket);
    }
  });

  socket.on("close", () => dropConnection(socket));
  socket.on("error", () => dropConnection(socket));
});

server.on("listening", () => {
  console.log(`Physics signaling server: ws://0.0.0.0:${port}`);
});

server.on("error", (error) => {
  console.error(`Signaling server error: ${error.message}`);
  process.exitCode = 1;
});
