"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";

interface OrderSummary {
  id: string;
  status: string;
  totalPaise: number;
  restaurant: { name: string } | null;
  placedAt: string;
}

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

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

  if (loading) return <p>Loading orders…</p>;

  return (
    <>
      <h1>Your orders</h1>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {orders.length === 0 ? (
        <p className="muted">No orders yet. <Link href="/restaurants">Order something</Link></p>
      ) : (
        <ul className="clean">
          {orders.map((o) => (
            <li key={o.id} className="card">
              <strong>{o.restaurant?.name ?? "Restaurant"}</strong> — {inr(o.totalPaise)} ·{" "}
              <span className="badge">{o.status}</span>{" "}
              <span className="muted">{new Date(o.placedAt).toLocaleString("en-IN")}</span>
              <div><Link href={`/orders/${o.id}`}>Track order</Link></div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
