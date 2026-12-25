"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { AlertTriangleIcon, ArrowRightIcon, BagIcon, SparklesIcon } from "@/components/Icons";

interface OrderSummary {
  id: string;
  status: string;
  totalPaise: number;
  restaurant: { name: string } | null;
  placedAt: string;
}

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

function statusBadgeClass(status: string): string {
  if (status === "delivered") return "badge badge-safe";
  if (status === "cancelled") return "badge badge-danger";
  if (status === "out_for_delivery" || status === "preparing") return "badge badge-info";
  return "badge badge-warn";
}

export default function OrdersPage() {
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ orders: OrderSummary[] }>("/api/orders");
      setOrders(data.orders);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load orders");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div style={{ display: "grid", gap: "1rem", maxWidth: "52rem", margin: "0 auto" }}>
        <div className="skeleton" style={{ height: 42, width: "40%" }} />
        <div className="skeleton" style={{ height: 110 }} />
        <div className="skeleton" style={{ height: 110 }} />
      </div>
    );
  }

  return (
    <div style={{ maxWidth: "52rem", margin: "0 auto", display: "grid", gap: "1.25rem" }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <h1>Your orders</h1>
        <p className="muted small">Order statuses advance on a persisted simulated delivery timeline.</p>
      </div>

      {error ? (
        <div className="alert alert-error" role="alert">
          <AlertTriangleIcon size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="alert-body">{error}</div>
        </div>
      ) : null}

      {orders.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon">
            <BagIcon size={24} />
          </span>
          <h2>No orders yet</h2>
          <p className="muted small">Place your first order via Genie or browse restaurant menus.</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", justifyContent: "center" }}>
            <Link href="/genie" className="btn">
              <SparklesIcon size={16} /> Order with Genie
            </Link>
            <Link href="/restaurants" className="btn btn-secondary">Browse restaurants</Link>
          </div>
        </div>
      ) : (
        <ul className="clean" style={{ display: "grid", gap: "0.85rem" }}>
          {orders.map((o) => (
            <li
              key={o.id}
              className="card card-interactive"
              style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}
            >
              <div style={{ display: "grid", gap: "0.3rem", minWidth: 0 }}>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" }}>
                  <strong>{o.restaurant?.name ?? "Restaurant"}</strong>
                  <span className={statusBadgeClass(o.status)}>{o.status.replace(/_/g, " ")}</span>
                </div>
                <p className="xs muted tabular">
                  {inr(o.totalPaise)} · Placed {new Date(o.placedAt).toLocaleString("en-IN")}
                </p>
              </div>
              <Link href={`/orders/${o.id}`} className="btn btn-secondary btn-sm">
                Track order <ArrowRightIcon size={14} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
