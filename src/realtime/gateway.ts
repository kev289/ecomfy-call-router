import type { IncomingMessage } from "node:http";
import { WebSocket, type WebSocketServer } from "ws";
import { connectAgent, disconnectAgent } from "../services/call-router.service";
import { agentView, markDelivered, monitorView } from "../services/views.service";
import { bus, type Notice } from "./bus";

const HEARTBEAT_MS = 5_000;
const BROADCAST_MS = 100;

export function startGateway(wss: WebSocketServer) {
  const agents = new Map<string, Set<WebSocket>>();
  const monitors = new Set<WebSocket>();
  const alive = new WeakSet<WebSocket>();
  const presence = new Map<string, Promise<unknown>>();
  let scheduled: NodeJS.Timeout | undefined;

  const send = (socket: WebSocket, message: unknown) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };

  const sendAgent = async (agentId: string, sockets: Iterable<WebSocket>) => {
    const view = await agentView(agentId);
    for (const socket of sockets) send(socket, { type: "state", view });
  };

  const sendMonitors = async (sockets: Iterable<WebSocket>) => {
    const view = await monitorView();
    for (const socket of sockets) send(socket, { type: "state", view });
  };

  const broadcast = async () => {
    scheduled = undefined;
    await Promise.all([
      ...[...agents].map(([id, sockets]) => sendAgent(id, sockets)),
      monitors.size > 0 ? sendMonitors(monitors) : undefined,
    ]);
  };

  const syncPresence = (agentId: string) => {
    const next = (presence.get(agentId) ?? Promise.resolve())
      .then(() => (agents.has(agentId) ? connectAgent(agentId) : disconnectAgent(agentId)))
      .catch((error) => console.error("Presencia", agentId, error));
    presence.set(agentId, next);
    return next;
  };

  bus.on("change", () => {
    scheduled ??= setTimeout(() => broadcast().catch(console.error), BROADCAST_MS);
  });

  bus.on("notice", (agentId: string, notice: Notice) => {
    for (const socket of agents.get(agentId) ?? []) send(socket, notice);
  });

  async function onAgent(socket: WebSocket, agentId: string) {
    if (!(await agentView(agentId))) return socket.close(1008, "Agente desconocido");
    if (socket.readyState !== WebSocket.OPEN) return;

    const sockets = agents.get(agentId) ?? new Set();
    const isFirst = sockets.size === 0;
    agents.set(agentId, sockets.add(socket));

    socket.on("message", (raw) => {
      const message = parseAck(raw.toString());
      if (message) markDelivered(agentId, message).catch(console.error);
    });
    socket.on("close", () => {
      sockets.delete(socket);
      if (sockets.size === 0) {
        agents.delete(agentId);
        syncPresence(agentId);
      }
    });

    if (isFirst) await syncPresence(agentId);
    await sendAgent(agentId, [socket]);
  }

  wss.on("connection", (socket: WebSocket, request: IncomingMessage) => {
    alive.add(socket);
    socket.on("pong", () => alive.add(socket));
    socket.on("error", console.error);

    const query = new URL(request.url ?? "/", "http://localhost").searchParams;
    const agentId = query.get("agentId");
    if (agentId) {
      onAgent(socket, agentId).catch(console.error);
      return;
    }
    monitors.add(socket);
    socket.on("close", () => monitors.delete(socket));
    sendMonitors([socket]).catch(console.error);
  });

  setInterval(() => {
    for (const socket of wss.clients) {
      if (!alive.has(socket)) {
        socket.terminate();
        continue;
      }
      alive.delete(socket);
      socket.ping();
    }
  }, HEARTBEAT_MS);
}

function parseAck(raw: string): string[] | null {
  try {
    const message = JSON.parse(raw);
    return message.type === "ack" && Array.isArray(message.offerIds) ? message.offerIds : null;
  } catch {
    return null;
  }
}
