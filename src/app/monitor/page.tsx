"use client";

import type { FormEvent } from "react";
import { AGENT_STATUS_LABELS, CALL_STATUS_LABELS } from "../../components/labels";
import { post, useLive } from "../../components/use-live";
import type { MonitorView } from "../../services/views.service";

const CURRENT = {
  distributing: "Llamadas en distribución",
  availableAgents: "Agentes disponibles",
  busyAgents: "Agentes ocupados",
  undeliveredOffers: "Ofertas sin entregar tras 2 s",
  stalledConnections: "Asignadas sin conectar tras 10 s",
} as const;

const TOTALS = {
  incoming: "Llamadas entrantes",
  everAssigned: "Llamadas asignadas alguna vez",
  unanswered: "Llamadas sin respuesta",
  abandoned: "Llamadas abandonadas",
  technicalFailures: "Fallos técnicos tras aceptar",
} as const;

const seconds = (ms: number | null) => (ms === null ? "—" : `${(ms / 1000).toFixed(1)} s`);

function simulateCall(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  post("/api/webhooks/telephony", {
    provider: "simulator",
    type: "call.incoming",
    eventId: crypto.randomUUID(),
    providerCallId: crypto.randomUUID(),
    occurredAt: new Date().toISOString(),
    from: form.get("from"),
    campaign: form.get("campaign"),
    product: form.get("product"),
  });
}

export default function MonitorPage() {
  const { view, connected } = useLive<MonitorView>("role=monitor");
  if (!view) return <p>Conectando…</p>;

  return (
    <main>
      <h1>Monitoreo {!connected && "(reconectando…)"}</h1>

      <form onSubmit={simulateCall}>
        <input name="from" defaultValue="+13055550100" aria-label="Origen" required />
        <input name="campaign" defaultValue="auto-fl" aria-label="Campaña" required />
        <input name="product" defaultValue="auto" aria-label="Producto" required />
        <button>Simular llamada</button>
      </form>

      <h2>Ahora</h2>
      <ul>
        {Object.entries(CURRENT).map(([key, label]) => (
          <li key={key}>
            {label}: {view.indicators[key as keyof typeof CURRENT]}
          </li>
        ))}
        <li>Espera más larga sin agente: {seconds(view.indicators.oldestWaitingMs)}</li>
      </ul>

      <h2>Acumulado (todo el historial)</h2>
      <ul>
        {Object.entries(TOTALS).map(([key, label]) => (
          <li key={key}>
            {label}: {view.indicators[key as keyof typeof TOTALS]}
          </li>
        ))}
        <li>
          Tiempo promedio de primera asignación: {seconds(view.indicators.avgFirstAssignmentMs)}
        </li>
      </ul>

      <h2>Llamadas (últimas 50)</h2>
      <table>
        <thead>
          <tr>
            {["ID", "Campaña", "Producto", "Entrada", "Estado", "Ganador", "Primera asignación", "Último timbre", "Conexión", ""].map(
              (title) => (
                <th key={title}>{title}</th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {view.calls.map((call) => (
            <tr key={call.id}>
              <td title={call.id}>{call.id.slice(0, 8)}</td>
              <td>{call.campaign}</td>
              <td>{call.product}</td>
              <td>{new Date(call.receivedAt).toLocaleTimeString()}</td>
              <td>{CALL_STATUS_LABELS[call.status]}</td>
              <td>{call.winner?.name ?? "—"}</td>
              <td>{seconds(call.firstAssignmentMs)}</td>
              <td>{seconds(call.ringMs)}</td>
              <td>{seconds(call.connectMs)}</td>
              <td>
                {!call.endedAt && (
                  <button onClick={() => post(`/api/calls/${call.id}/hangup`)}>
                    Prospecto cuelga
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Agentes</h2>
      <table>
        <thead>
          <tr>
            {["Nombre", "Estado", "Campañas", "Productos", "Recibidas", "Aceptadas"].map((title) => (
              <th key={title}>{title}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {view.agents.map((agent) => (
            <tr key={agent.id}>
              <td>{agent.name}</td>
              <td>{AGENT_STATUS_LABELS[agent.status]}</td>
              <td>{agent.campaigns.join(", ")}</td>
              <td>{agent.products.join(", ")}</td>
              <td>{agent.received}</td>
              <td>{agent.accepted}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
