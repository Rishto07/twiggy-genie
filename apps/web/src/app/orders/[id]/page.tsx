"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { API_BASE_URL, apiFetch } from "@/lib/api";
import { AlertTriangleIcon, CheckCircleIcon, ClockIcon, RefreshIcon } from "@/components/Icons";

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

const STAGES = [
  { key: "placed", label: "Placed" },
  { key: "accepted", label: "Accepted" },
  { key: "preparing", label: "Preparing" },
  { key: "out_for_delivery", label: "Out for delivery" },
  { key: "delivered", label: "Delivered" },
];
const CANCELLABLE = ["placed", "accepted"];
const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

export default function TrackOrderPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<TrackResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [live, setLive] = useState(false);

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

  // Live pushed updates via authenticated SSE; falls back cleanly to manual refresh.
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
      es.close();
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

  if (loading) {
    return (
      <div style={{ display: "grid", gap: "1rem", maxWidth: "52rem", margin: "0 auto" }}>
        <div className="skeleton" style={{ height: 42, width: "45%" }} />
        <div className="skeleton" style={{ height: 220 }} />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="empty-state" role="alert" style={{ maxWidth: "34rem", margin: "2rem auto" }}>
        <span className="empty-icon" style={{ background: "var(--danger-soft)", color: "var(--danger)" }}>
          <AlertTriangleIcon size={22} />
        </span>
        <h2>Order unavailable</h2>
        <p className="muted small">{error ?? "Could not find this order."}</p>
        <Link href="/orders" className="btn btn-secondary">← All orders</Link>
      </div>
    );
  }

  const isCancelled = data.order.status === "cancelled";
  const currentIdx = STAGES.findIndex((s) => s.key === data.order.status);

  return (
    <div style={{ maxWidth: "52rem", margin: "0 auto", display: "grid", gap: "1.25rem" }}>
      <p className="small"><Link href="/orders">← All orders</Link></p>

      <div className="page-header-row" style={{ marginBottom: 0 }}>
        <div>
          <h1>Order tracking</h1>
          <p className="muted small" style={{ marginTop: "0.25rem", display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
            <span>Simulated delivery timeline (no real driver location).</span>
            {live ? (
              <span className="badge badge-safe">
                <span className="pulse-dot" /> Live updates on
              </span>
            ) : null}
          </p>
        </div>
        <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => void load()}>
          <RefreshIcon size={15} /> Refresh
        </button>
      </div>

      {error ? (
        <div className="alert alert-error" role="alert">
          <AlertTriangleIcon size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="alert-body">{error}</div>
        </div>
      ) : null}
      {notice ? (
        <div className="alert alert-success" role="status">
          <CheckCircleIcon size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="alert-body">{notice}</div>
        </div>
      ) : null}

      {/* Visual Lifecycle Stepper */}
      <section className="card" aria-label="Order status progress" style={{ display: "grid", gap: "1.25rem" }}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-start", gap: "0.5rem" }}>
          <div>
            <h2 style={{ fontSize: "1.35rem" }}>{data.order.restaurant?.name ?? "Restaurant"}</h2>
            <p className="xs muted">{data.order.restaurant?.city} · Order <span className="mono">{data.order.id.slice(0, 8)}</span></p>
          </div>
          <div style={{ textAlign: "right" }}>
            <span className={isCancelled ? "badge badge-danger" : data.order.status === "delivered" ? "badge badge-safe" : "badge badge-info"}>
              {data.order.status.replace(/_/g, " ")}
            </span>
            {data.order.etaMinutes && !isCancelled && data.order.status !== "delivered" ? (
              <p className="xs muted" style={{ marginTop: "0.3rem", display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "0.25rem" }}>
                <ClockIcon size={12} /> ETA ~{data.order.etaMinutes} min
              </p>
            ) : null}
          </div>
        </div>

        <ol className="timeline">
          {STAGES.map((stage, idx) => {
            const event = data.history.find((h) => h.status === stage.key);
            const cls = isCancelled
              ? idx === 0 ? "done" : ""
              : idx < currentIdx
                ? "done"
                : idx === currentIdx
                  ? "current"
                  : "";
            return (
              <li key={stage.key} className={`timeline-step ${cls}`}>
                <span className="timeline-dot" aria-hidden="true">
                  {idx < currentIdx || (stage.key === "delivered" && data.order.status === "delivered") ? "✓" : idx + 1}
                </span>
                <div>
                  <strong className="small">{stage.label}</strong>
                  <div className="xs muted">
                    {event
                      ? new Date(event.at).toLocaleString("en-IN")
                      : data.nextStage?.status === stage.key && data.nextStage.expectedAt
                        ? `Expected around ${new Date(data.nextStage.expectedAt).toLocaleTimeString("en-IN")}`
                        : "Pending"}
                  </div>
                </div>
              </li>
            );
          })}
          {isCancelled ? (
            <li className="timeline-step cancelled">
              <span className="timeline-dot" aria-hidden="true">✕</span>
              <div>
                <strong className="small" style={{ color: "var(--danger)" }}>Cancelled</strong>
                <div className="xs muted">
                  {(() => {
                    const ev = data.history.find((h) => h.status === "cancelled");
                    return ev ? new Date(ev.at).toLocaleString("en-IN") : "";
                  })()}
                </div>
              </div>
            </li>
          ) : null}
        </ol>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem", alignItems: "center", paddingTop: "0.75rem", borderTop: "1px solid var(--line)" }}>
          {CANCELLABLE.includes(data.order.status) ? (
            <button type="button" className="btn-danger btn-sm" disabled={busy} onClick={() => void cancel()}>
              Cancel order
            </button>
          ) : (
            <p className="xs muted">Cancellation is only available while an order is placed or accepted (before preparation starts).</p>
          )}
        </div>
      </section>

      {/* Itemized Snapshot */}
      <section className="card" aria-label="Order items" style={{ display: "grid", gap: "0.65rem" }}>
        <h2 style={{ fontSize: "1.2rem" }}>Items ordered</h2>
        <ul className="clean" style={{ display: "grid", gap: "0.4rem" }}>
          {data.order.items.map((i) => (
            <li key={i.dishId ?? i.name} style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }} className="small">
              <span>{i.name} × {i.quantity}</span>
              <strong className="tabular">{inr(i.lineTotalPaise)}</strong>
            </li>
          ))}
        </ul>
        <div style={{ display: "flex", justifyContent: "space-between", paddingTop: "0.6rem", borderTop: "1px solid var(--line)" }}>
          <strong>Total paid (simulated)</strong>
          <strong className="tabular">{inr(data.order.totalPaise)}</strong>
        </div>
      </section>
    </div>
  );
}
