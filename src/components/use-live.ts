"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MissedOffer } from "../services/missed-offers.service";

const RETRY_MS = 1_000;

export function useLive<T>(query: string) {
  const [view, setView] = useState<T>();
  const [connected, setConnected] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [missed, setMissed] = useState<MissedOffer[]>([]);
  const socketRef = useRef<WebSocket>(undefined);

  useEffect(() => {
    let retry: ReturnType<typeof setTimeout>;
    let stopped = false;

    function open() {
      const scheme = location.protocol === "https:" ? "wss" : "ws";
      const socket = new WebSocket(`${scheme}://${location.host}/ws?${query}`);
      socketRef.current = socket;
      socket.onopen = () => setConnected(true);
      socket.onmessage = ({ data }) => {
        const message = JSON.parse(data);
        if (message.type === "state") setView(message.view);
        if (message.type === "offer_taken") setNotice("La llamada ya fue tomada por otro agente");
        if (message.type === "missed_offers") setMissed(message.offers);
      };
      socket.onclose = () => {
        setConnected(false);
        if (!stopped) retry = setTimeout(open, RETRY_MS);
      };
    }

    open();
    return () => {
      stopped = true;
      clearTimeout(retry);
      socketRef.current?.close();
    };
  }, [query]);

  const send = useCallback((message: unknown) => {
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }, []);

  return { view, connected, notice, setNotice, missed, setMissed, send };
}

export async function post(url: string, body: unknown = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { ok: response.ok, data: await response.json() };
}
