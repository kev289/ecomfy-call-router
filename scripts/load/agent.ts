import { WebSocket } from "ws";
import { sleep } from "./environment";

type Options = { base: string; agentId: string; reactionMs: number; readyMs: number };

type State = {
  agent: { workState: string; isOnline: boolean };
  offers: { id: string; call: { providerCallId: string } }[];
  currentCall: unknown;
};

export type AgentLog = {
  firstSeen: Map<string, number>;
  acceptMs: number[];
  outcomes: string[];
  messages: number;
  bytes: number;
};

// Simula un agente en la prueba de carga: acepta ofertas y se marca listo después del wrap-up
export function connectAgent(log: AgentLog, options: Options) {
  const { base, agentId, reactionMs, readyMs } = options;
  const socket = new WebSocket(`${base.replace("http", "ws")}/ws?agentId=${agentId}`);
  const acked = new Set<string>();
  const tried = new Set<string>();
  let view: State | undefined;
  let busy = false;

  const post = (path: string, body: unknown = {}) =>
    fetch(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  const nextOffer = () => view?.offers.find((offer) => !tried.has(offer.id));

  async function act() {
    if (busy || !view) return;
    const { workState } = view.agent;
    if (workState !== "WRAP_UP" && (workState !== "IDLE" || !nextOffer())) return;

    busy = true;
    try {
      if (workState === "WRAP_UP") {
        await sleep(readyMs);
        await post(`/api/agents/${agentId}/ready`);
      } else {
        await sleep(reactionMs);
        const offer = nextOffer();
        if (!offer) return;
        tried.add(offer.id);
        const startedAt = performance.now();
        const response = await post(`/api/offers/${offer.id}/accept`, { agentId });
        log.acceptMs.push(performance.now() - startedAt);
        const body = (await response.json()) as { outcome?: string };
        log.outcomes.push(body.outcome ?? `http_${response.status}`);
      }
    } catch {
      log.outcomes.push("network_error");
    } finally {
      busy = false;
    }
  }

  socket.on("message", (raw) => {
    const text = raw.toString();
    log.messages++;
    log.bytes += text.length;
    const message = JSON.parse(text);
    if (message.type !== "state") return;
    view = message.view as State;

    const unseen = view.offers.filter((offer) => !acked.has(offer.id));
    for (const offer of unseen) {
      acked.add(offer.id);
      const key = offer.call.providerCallId;
      if (!log.firstSeen.has(key)) log.firstSeen.set(key, Date.now());
    }
    if (unseen.length > 0) {
      socket.send(JSON.stringify({ type: "ack", offerIds: unseen.map((o) => o.id) }));
    }
  });

  const timer = setInterval(act, 100);
  return {
    isOnline: () => view?.agent.isOnline === true,
    close: () => {
      clearInterval(timer);
      socket.close();
    },
  };
}
