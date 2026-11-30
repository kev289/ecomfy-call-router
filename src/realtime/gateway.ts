import type { IncomingMessage } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket, type WebSocketServer } from "ws";
import { coalesce } from "@/lib/coalesce";
import { connectAgent, disconnectAgent } from "@/services/call-router.service";
import { agentView, agentViews, markDelivered, monitorView } from "@/services/views.service";
import type { Notice } from "@/types/realtime";
import { bus } from "./bus";

const HEARTBEAT_MS = 5_000;
const BROADCAST_MS = 100;

export function startGateway(wss: WebSocketServer) {
  const agents = new Map<string, Set<WebSocket>>();
  const monitors = new Set<WebSocket>();
  const alive = new WeakSet<WebSocket>();
  const presence = new Map<string, Promise<unknown>>();

  const send = (socket: WebSocket, message: unknown) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };

  const broadcast = coalesce(async () => {
    if (agents.size > 0) {
      const views = await agentViews([...agents.keys()]);
      for (const [agentId, view] of views) {
        for (const socket of agents.get(agentId) ?? []) send(socket, { type: "state", view });
      }
    }
    if (monitors.size > 0) {
      const view = await monitorView();
      for (const socket of monitors) send(socket, { type: "state", view });
    }
    await sleep(BROADCAST_MS);
  });

  const syncPresence = (agentId: string) => {
    const next = (presence.get(agentId) ?? Promise.resolve())
      .then(() => (agents.has(agentId) ? connectAgent(agentId) : disconnectAgent(agentId)))
      .catch((error) => console.error("Presencia", agentId, error));
    presence.set(agentId, next);
    return next;
  };

  bus.on("change", () => void broadcast());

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
    await broadcast();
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
    void broadcast();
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
