"use client";

import { useEffect, useRef, useState } from "react";
import type { AgentView } from "../services/views.service";
import { MISSED_OUTCOME_LABELS, WORK_STATE_LABELS } from "./labels";
import { post, useLive } from "./use-live";

const MESSAGES: Record<string, string> = {
  already_taken: "La llamada ya fue tomada",
  offer_not_available: "La oferta ya no está disponible",
  agent_not_available: "No estás disponible",
  offer_not_found: "La oferta no existe",
};

export function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function AgentPanel({ agentId }: { agentId: string }) {
  const { view, connected, notice, setNotice, missed, setMissed, send } = useLive<AgentView>(
    `agentId=${agentId}`,
  );
  const now = useNow();
  const seenOffers = useRef(new Set<string>());

  useEffect(() => {
    const unseen = view?.offers.filter((o) => !seenOffers.current.has(o.id)) ?? [];
    for (const offer of unseen) seenOffers.current.add(offer.id);
    if (unseen.length > 0) setNotice(undefined);
  }, [view, setNotice]);

  useEffect(() => {
    const offerIds = view?.offers.filter((o) => !o.deliveredAt).map((o) => o.id) ?? [];
    if (offerIds.length > 0) send({ type: "ack", offerIds });
  }, [view, send]);

  if (!view) return <p>Conectando…</p>;
  const { agent, offers, currentCall } = view;
  const secondsUntil = (until: string | Date) =>
    Math.max(0, Math.ceil((new Date(until).getTime() - now) / 1000));
  const secondsSince = (since: string | Date) =>
    Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));

  async function answer(offerId: string, action: "accept" | "reject") {
    const { data } = await post(`/api/offers/${offerId}/${action}`, { agentId });
    if (data.outcome) setNotice(MESSAGES[data.outcome]);
  }

  return (
    <section>
      <h2>{agent.name}</h2>
      <p>
        {connected ? "En línea" : "Sin conexión, reintentando…"} ·{" "}
        {WORK_STATE_LABELS[agent.workState]}
      </p>
      {notice && <p role="status">{notice}</p>}

      {missed.length > 0 && (
        <article role="status">
          <h3>Mientras estabas desconectado</h3>
          <ul>
            {missed.map((call) => (
              <li key={call.callId}>
                {call.fromNumber} · {call.campaign} · {call.product}:{" "}
                {MISSED_OUTCOME_LABELS[call.outcome]}
              </li>
            ))}
          </ul>
          <button onClick={() => setMissed([])}>Entendido</button>
        </article>
      )}

      {currentCall && (
        <article>
          <h3>
            {currentCall.status === "ASSIGNED"
              ? `Conectando… ${secondsSince(currentCall.assignedAt!)} s`
              : "En llamada"}
          </h3>
          <p role="status">Ganaste la llamada</p>
          <p>
            {currentCall.fromNumber} · {currentCall.campaign} · {currentCall.product}
          </p>
          {currentCall.status === "IN_PROGRESS" && (
            <button onClick={() => post(`/api/calls/${currentCall.id}/hangup`, { agentId })}>
              Finalizar
            </button>
          )}
        </article>
      )}

      {agent.workState === "IDLE" && (
        <button onClick={() => post(`/api/agents/${agentId}/pause`)}>Pasar a ocupado</button>
      )}
      {agent.workState === "PAUSED" && (
        <button onClick={() => post(`/api/agents/${agentId}/resume`)}>Pasar a disponible</button>
      )}

      {agent.workState === "WRAP_UP" && (
        <button onClick={() => post(`/api/agents/${agentId}/ready`)}>Listo</button>
      )}

      <h3>Llamadas entrantes</h3>
      {offers.length === 0 && <p>No hay llamadas sonando</p>}
      {offers.map(({ id, call }) => (
        <article key={id}>
          <p>
            {call.isPriority && <strong>Prioritaria · </strong>}
            {call.fromNumber} · {call.campaign} · {call.product}
            {call.ringExpiresAt && ` · ${secondsUntil(call.ringExpiresAt)} s`}
          </p>
          <button onClick={() => answer(id, "accept")}>Aceptar</button>
          <button onClick={() => answer(id, "reject")}>Rechazar</button>
        </article>
      ))}
    </section>
  );
}
