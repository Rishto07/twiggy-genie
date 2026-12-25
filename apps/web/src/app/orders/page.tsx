"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { EmptyState, ErrorBanner, SkeletonCard } from "@/components/UiPrimitives";
import { ArrowRightIcon, BagIcon, SparklesIcon } from "@/components/Icons";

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
      <div style={{ display: "grid", gap: "1rem", maxWidth: "54rem", margin: "0 auto" }}>
        <SkeletonCard height={42} />
        <SkeletonCard height={100} />
        <SkeletonCard height={100} />
      </div>
    );
  }

  return (
    <div style={{ maxWidth: "54rem", margin: "0 auto", display: "grid", gap: "1.25rem" }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <h1>Your orders</h1>
        <p className="muted small">Order statuses advance on a persisted simulated delivery timeline. No real driver location is simulated.</p>
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void load()} /> : null}

      {orders.length === 0 ? (
        <EmptyState
          icon={<BagIcon size={24} />}
          title="No orders yet"
          description="Place your first order via Genie or browse kitchen menus."
          actions={
            <>
              <Link href="/genie" className="btn btn-mango">
                <SparklesIcon size={16} /> Order with Genie
              </Link>
              <Link href="/restaurants" className="btn btn-secondary">Browse kitchens</Link>
            </>
          }
        />
      ) : (
        <ul className="clean" style={{ display: "grid", gap: "0.85rem" }}>
          {orders.map((o) => (
            <li key={o.id} className="card card-interactive order-card">
              <div className="order-card-meta">
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" }}>
                  <strong style={{ color: "var(--brand)" }}>{o.restaurant?.name ?? "Kitchen"}</strong>
                  <span className={statusBadgeClass(o.status)}>{o.status.replace(/_/g, " ")}</span>
                </div>
                <p className="xs muted tabular">
                  <strong style={{ color: "var(--ink)" }}>{inr(o.totalPaise)}</strong> · Placed {new Date(o.placedAt).toLocaleString("en-IN")}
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
