"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AgentPanel } from "../../components/agent-panel";
import { post } from "../../components/use-live";

type Agent = { id: string; name: string };

const list = (value: FormDataEntryValue | null) =>
  String(value)
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

export default function AgentPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string>();

  const load = () => fetch("/api/agents").then(async (r) => setAgents(await r.json()));

  useEffect(() => {
    setSelected(new URLSearchParams(location.search).get("id"));
    load();
  }, []);

  function select(id: string) {
    history.replaceState(null, "", `?id=${id}`);
    setSelected(id);
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const { ok, data } = await post("/api/agents", {
      name: form.get("name"),
      campaigns: list(form.get("campaigns")),
      products: list(form.get("products")),
    });
    setError(ok ? undefined : data.error);
    if (ok) {
      await load();
      select(data.id);
    }
  }

  if (selected) return <AgentPanel key={selected} agentId={selected} />;

  return (
    <main>
      <h1>Agentes</h1>
      <ul>
        {agents.map((agent) => (
          <li key={agent.id}>
            <button onClick={() => select(agent.id)}>{agent.name}</button>
          </li>
        ))}
      </ul>
      <h2>Crear agente</h2>
      <form onSubmit={create}>
        <input name="name" placeholder="Nombre" required />
        <input name="campaigns" defaultValue="auto-fl" placeholder="Campañas (con comas)" required />
        <input name="products" defaultValue="auto" placeholder="Productos (con comas)" required />
        <button>Crear</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
