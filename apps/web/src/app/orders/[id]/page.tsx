"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { API_BASE_URL, apiFetch } from "@/lib/api";

interface TrackResponse {
  order: {
    id: string;
    status: string;
    simulator: string;
    totalPaise: number;
    currency: string;
    etaMinutes: number | null;
    expectedDeliveryAt: string | null;
    placedAt: string;
    restaurant: { name: string; city: string } | null;
    items: { dishId: string | null; name: string; quantity: number; unitPricePaise: number; lineTotalPaise: number }[];
  };
  history: { status: string; note: string | null; at: string }[];
  nextStage: { status: string; expectedAt: string | null } | null;
}

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;
const CANCELLABLE = ["placed", "accepted"];

export default function TrackOrderPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<TrackResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await apiFetch<TrackResponse>(`/api/orders/${params.id}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load order");
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    void load();
  }, [load]);

  // Live pushed updates via authenticated SSE; falls back to manual/polled refresh.
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !("EventSource" in window)) return;
    const es = new EventSource(`${API_BASE_URL}/api/orders/${params.id}/events`, { withCredentials: true });
    es.onopen = () => setLive(true);
    es.addEventListener("order_status", (event) => {
      const payload = JSON.parse((event as MessageEvent).data) as TrackResponse;
      setData(payload);
    });
    es.addEventListener("order_stream_end", () => {
      setLive(false);
      es.close();
      void load();
    });
    es.onerror = () => {
      setLive(false);
      es.close(); // browsers retry automatically otherwise; we reconnect via reload instead
      void load();
    };
    return () => es.close();
  }, [params.id, load]);

  async function cancel() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/orders/${params.id}/cancel`, { method: "POST", body: JSON.stringify({}) });
      setNotice("Order cancelled.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel order");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p>Loading order…</p>;
  if (!data) return <p className="error" role="alert">{error ?? "Order unavailable"}</p>;

  return (
    <>
      <p><Link href="/orders">← All orders</Link></p>
      <h1>Order tracking</h1>
      <p className="muted">
        Simulated order — status advances on a demo timeline (no real delivery or driver location).
        {live ? " Live updates are on." : ""}
      </p>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      <section className="card">
        <p>
          <strong>{data.order.restaurant?.name}</strong> ({data.order.restaurant?.city}) · <span className="badge">{data.order.status}</span> · Total {inr(data.order.totalPaise)}
        </p>
        {data.order.etaMinutes ? <p>Estimated delivery: about {data.order.etaMinutes} minutes from ordering.</p> : null}
        {data.nextStage ? (
          <p className="muted">
            Next: {data.nextStage.status}
            {data.nextStage.expectedAt ? ` (around ${new Date(data.nextStage.expectedAt).toLocaleTimeString("en-IN")})` : ""}
          </p>
        ) : null}
        <ul className="clean">
          {data.order.items.map((i) => (
            <li key={i.dishId ?? i.name}>{i.name} × {i.quantity} — {inr(i.lineTotalPaise)}</li>
          ))}
        </ul>
        <p>
          <button type="button" className="secondary" disabled={busy} onClick={() => void load()}>Refresh status</button>{" "}
          {CANCELLABLE.includes(data.order.status) ? (
            <button type="button" disabled={busy} onClick={() => void cancel()}>Cancel order</button>
          ) : (
            <span className="muted">Cancellation is only available before preparation starts.</span>
          )}
        </p>
      </section>
      <section className="card" aria-label="Status history">
        <h2>Status history (simulated)</h2>
        <ol>
          {data.history.map((h, i) => (
            <li key={`${h.status}-${i}`}>
              {h.status} — {new Date(h.at).toLocaleString("en-IN")}
              {h.note ? <span className="muted"> · {h.note}</span> : null}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
