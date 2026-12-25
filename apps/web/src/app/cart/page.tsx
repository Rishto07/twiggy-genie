"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { ConstraintProof } from "@/components/ConstraintProof";
import {
  AlertTriangleIcon,
  BagIcon,
  ClockIcon,
  MinusIcon,
  PlusIcon,
  ShieldCheckIcon,
  SparklesIcon,
  TrashIcon,
} from "@/components/Icons";

interface CartItem {
  dishId: string;
  name: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
}
interface CartView {
  cart: { id: string; restaurantId: string | null; version: number } | null;
  budget?: { effectiveBudgetPaise: number | null; remainingBudgetPaise: number | null };
  restaurant: { name: string } | null;
  eta: { etaMinutes: number } | null;
  items: CartItem[];
  pricing: { subtotalPaise: number; deliveryFeePaise: number; taxPaise: number; totalPaise: number; currency: string };
}
interface Preview {
  confirmationToken: string;
  expiresAt: string;
  requiresHighValueConfirmation: boolean;
  highValueConfirmed: boolean;
  pricing: CartView["pricing"];
  eta: { etaMinutes: number };
  delivery: Record<string, unknown>;
}

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

export default function CartPage() {
  const router = useRouter();
  const [cart, setCart] = useState<CartView | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setCart(await apiFetch<CartView>("/api/cart"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load cart");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setPreview(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  async function setQty(dishId: string, quantity: number) {
    await run(() => apiFetch(`/api/cart/items/${dishId}`, { method: "PATCH", body: JSON.stringify({ quantity }) }));
  }

  async function doPreview() {
    setBusy(true);
    setError(null);
    try {
      setPreview(await apiFetch<Preview>("/api/cart/preview", { method: "POST", body: JSON.stringify({}) }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not preview order");
    } finally {
      setBusy(false);
    }
  }

  async function doConfirmHighValue() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch<Preview>("/api/cart/preview/high-value-confirmation", {
        method: "POST",
        body: JSON.stringify({ confirmationToken: preview.confirmationToken }),
      });
      setPreview({ ...preview, highValueConfirmed: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm high-value order");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function doPlace() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const placed = await apiFetch<{ order: { id: string } }>("/api/orders", {
        method: "POST",
        body: JSON.stringify({ confirmationToken: preview.confirmationToken }),
      });
      router.push(`/orders/${placed.order.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not place order");
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div style={{ display: "grid", gap: "1rem", maxWidth: "56rem", margin: "0 auto" }}>
        <div className="skeleton" style={{ height: 44, width: "40%" }} />
        <div className="skeleton" style={{ height: 180 }} />
      </div>
    );
  }

  if (!cart) {
    return (
      <div className="empty-state" style={{ maxWidth: "34rem", margin: "2rem auto" }}>
        <span className="empty-icon">
          <BagIcon size={24} />
        </span>
        <h1>Sign in to view your cart</h1>
        <p className="muted small">{error ?? "Your cart is securely tied to your account."}</p>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", justifyContent: "center" }}>
          <Link href="/login" className="btn">Log in</Link>
          <Link href="/restaurants" className="btn btn-secondary">Browse restaurants</Link>
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: "58rem", margin: "0 auto", display: "grid", gap: "1.25rem" }}>
      <div className="page-header-row" style={{ marginBottom: 0 }}>
        <div>
          <h1>Your cart</h1>
          {cart.restaurant ? (
            <p className="muted small" style={{ marginTop: "0.3rem" }}>
              From <strong style={{ color: "var(--ink)" }}>{cart.restaurant.name}</strong>
              {cart.eta ? ` · ETA ~${cart.eta.etaMinutes} min` : ""}
            </p>
          ) : null}
        </div>
        {cart.items.length > 0 ? (
          <button
            type="button"
            className="btn-ghost btn-sm"
            disabled={busy}
            style={{ color: "var(--danger)" }}
            onClick={() => void run(() => apiFetch("/api/cart", { method: "DELETE" }))}
          >
            <TrashIcon size={15} /> Clear cart
          </button>
        ) : null}
      </div>

      {error ? (
        <div className="alert alert-error" role="alert">
          <AlertTriangleIcon size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="alert-body">{error}</div>
        </div>
      ) : null}

      {cart.items.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon">
            <BagIcon size={24} />
          </span>
          <h2>Your cart is empty</h2>
          <p className="muted small">Explore menus or ask Genie to put together a safe meal within your budget.</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", justifyContent: "center" }}>
            <Link href="/genie" className="btn">
              <SparklesIcon size={16} /> Ask Genie
            </Link>
            <Link href="/restaurants" className="btn btn-secondary">
              Browse restaurants
            </Link>
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "1.25rem" }}>
          <ul className="clean" style={{ display: "grid", gap: "0.75rem" }}>
            {cart.items.map((item) => (
              <li
                key={item.dishId}
                className="card"
                style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "0.85rem" }}
              >
                <div style={{ minWidth: 0, flex: "1 1 200px" }}>
                  <strong style={{ overflowWrap: "anywhere" }}>{item.name}</strong>
                  <div className="xs muted tabular">{inr(item.unitPricePaise)} each</div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "0.85rem", flexWrap: "wrap" }} aria-label={`Quantity for ${item.name}`}>
                  <div className="qty-stepper">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void setQty(item.dishId, item.quantity - 1)}
                      aria-label={`Decrease ${item.name} quantity`}
                    >
                      <MinusIcon size={14} />
                    </button>
                    <span className="qty-val" aria-live="polite">{item.quantity}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void setQty(item.dishId, item.quantity + 1)}
                      aria-label={`Increase ${item.name} quantity`}
                    >
                      <PlusIcon size={14} />
                    </button>
                  </div>
                  <strong className="tabular" style={{ minWidth: 68, textAlign: "right" }}>
                    {inr(item.lineTotalPaise)}
                  </strong>
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => void setQty(item.dishId, 0)}
                    aria-label={`Remove ${item.name}`}
                    style={{ color: "var(--danger)" }}
                  >
                    <TrashIcon size={15} />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          {/* Summary */}
          <section className="card" aria-label="Order summary" style={{ display: "grid", gap: "0.65rem" }}>
            <h2 style={{ fontSize: "1.25rem" }}>Order summary</h2>
            <div style={{ display: "flex", justifyContent: "space-between" }} className="small muted">
              <span>Subtotal</span>
              <span className="tabular">{inr(cart.pricing.subtotalPaise)}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }} className="small muted">
              <span>Delivery fee &amp; tax (simulated)</span>
              <span className="tabular">{inr(cart.pricing.deliveryFeePaise + cart.pricing.taxPaise)}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", paddingTop: "0.65rem", borderTop: "1px solid var(--line)", fontSize: "1.1rem" }}>
              <strong>Total payable</strong>
              <strong className="tabular">{inr(cart.pricing.totalPaise)}</strong>
            </div>
            {cart.budget?.effectiveBudgetPaise !== null && cart.budget?.effectiveBudgetPaise !== undefined ? (
              <p className="xs muted">
                Active budget ceiling: <strong>{inr(cart.budget.effectiveBudgetPaise)}</strong> ·{" "}
                <strong style={{ color: "var(--safe)" }}>{inr(Math.max(0, cart.budget.remainingBudgetPaise ?? 0))} remaining</strong>
              </p>
            ) : null}

            {!preview ? (
              <div style={{ paddingTop: "0.4rem" }}>
                <button type="button" className="btn-lg" disabled={busy} onClick={() => void doPreview()}>
                  <ShieldCheckIcon size={18} /> {busy ? "Checking safety & preparing preview…" : "Preview order"}
                </button>
              </div>
            ) : null}
          </section>

          {/* Checkout Preview & Explicit Confirmation */}
          {preview ? (
            <section
              className="card"
              aria-label="Order preview"
              style={{ borderColor: "var(--accent-soft-border)", background: "var(--accent-soft)", display: "grid", gap: "1rem" }}
            >
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                <h2>Confirm your order</h2>
                <span className="badge badge-warn">
                  <ClockIcon size={12} /> Expires {new Date(preview.expiresAt).toLocaleTimeString("en-IN")}
                </span>
              </div>

              <ConstraintProof
                title="Why this fits"
                rows={[
                  { label: "Safety checks", detail: "Diet, allergens & availability passed", status: "pass" },
                  {
                    label: "Delivery",
                    detail:
                      preview.delivery.type === "address"
                        ? `${String(preview.delivery.label ?? "Saved address")} — ${String(preview.delivery.line1 ?? "")}, ${String(preview.delivery.city ?? "")}`
                        : `City: ${String(preview.delivery.city ?? "—")} (no saved street address)`,
                    status: "pass",
                  },
                  { label: "Estimated ETA", detail: `~${preview.eta.etaMinutes} minutes`, status: "pass" },
                  { label: "Total payable", detail: inr(preview.pricing.totalPaise), status: "pass" },
                  ...(preview.requiresHighValueConfirmation
                    ? [
                        {
                          label: "High-value check (>₹2,000)",
                          detail: preview.highValueConfirmed ? "Acknowledged" : "Extra confirmation required",
                          status: preview.highValueConfirmed ? ("pass" as const) : ("warn" as const),
                        },
                      ]
                    : []),
                ]}
              />

              <p className="xs muted">
                Single-use authorization bound to cart version {cart.cart?.version}. Changing your cart, profile, or prices requires a fresh preview.
              </p>

              {preview.requiresHighValueConfirmation && !preview.highValueConfirmed ? (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem", alignItems: "center" }}>
                  <button type="button" className="btn-dark btn-lg" disabled={busy} onClick={() => void doConfirmHighValue()}>
                    I acknowledge this high-value order (&gt;₹2,000)
                  </button>
                </div>
              ) : null}

              <div className="checkout-sticky-bar" role="region" aria-label="Order confirmation action">
                <div>
                  <div className="xs muted">Total payable</div>
                  <strong className="tabular" style={{ fontSize: "1.1rem", color: "var(--brand)" }}>
                    {inr(preview.pricing.totalPaise)}
                  </strong>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.55rem" }}>
                  <button type="button" className="btn-secondary" disabled={busy} onClick={() => setPreview(null)}>
                    Back to cart
                  </button>
                  <button
                    type="button"
                    className="btn-lg"
                    disabled={busy || (preview.requiresHighValueConfirmation && !preview.highValueConfirmed)}
                    onClick={() => void doPlace()}
                  >
                    {busy ? "Placing order…" : `Confirm & place · ${inr(preview.pricing.totalPaise)}`}
                  </button>
                </div>
              </div>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
