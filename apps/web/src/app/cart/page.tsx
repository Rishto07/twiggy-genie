"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { ConstraintProof } from "@/components/ConstraintProof";
import { EmptyState, ErrorBanner, QuantityStepper, SkeletonCard } from "@/components/UiPrimitives";
import { BagIcon, ClockIcon, ShieldCheckIcon, SparklesIcon, TrashIcon } from "@/components/Icons";

interface CartItem {
  dishId: string;
  name: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
}
interface CartView {
  cart: { id: string; restaurantId: string | null; version: number; budgetCeilingPaise?: number | null } | null;
  budget?: {
    effectiveBudgetPaise: number | null;
    remainingBudgetPaise: number | null;
    profileBudgetPaise?: number | null;
  };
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
      <div className="checkout-layout">
        <SkeletonCard height={220} />
        <SkeletonCard height={260} />
      </div>
    );
  }

  if (!cart) {
    return (
      <EmptyState
        icon={<BagIcon size={24} />}
        title="Sign in to view your cart"
        description={error ?? "Your cart is securely tied to your account."}
        actions={
          <>
            <Link href="/login" className="btn">Log in</Link>
            <Link href="/restaurants" className="btn btn-secondary">Browse kitchens</Link>
          </>
        }
      />
    );
  }

  const effectiveBudget = cart.budget?.effectiveBudgetPaise ?? null;
  const profileBudget = cart.budget?.profileBudgetPaise ?? null;
  const hasTighterCeiling =
    effectiveBudget !== null && profileBudget !== null && effectiveBudget < profileBudget;

  return (
    <div style={{ display: "grid", gap: "1.25rem" }}>
      <div className="page-header-row" style={{ marginBottom: 0 }}>
        <div>
          <h1>Your cart</h1>
          {cart.restaurant ? (
            <p className="muted small" style={{ marginTop: "0.25rem" }}>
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

      {error ? <ErrorBanner message={error} onRetry={() => void load()} /> : null}

      {cart.items.length === 0 ? (
        <EmptyState
          icon={<BagIcon size={24} />}
          title="Your cart is empty"
          description="Explore menus or ask Genie to put together a safe meal within your budget."
          actions={
            <>
              <Link href="/genie" className="btn">
                <SparklesIcon size={16} /> Ask Genie
              </Link>
              <Link href="/restaurants" className="btn btn-secondary">Browse kitchens</Link>
            </>
          }
        />
      ) : (
        <div className="checkout-layout">
          {/* Left column: Items + Full Reviewable Order Preview */}
          <div style={{ display: "grid", gap: "1.15rem" }}>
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
                  <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
                    <QuantityStepper
                      value={item.quantity}
                      itemName={item.name}
                      disabled={busy}
                      onChange={(nextQty) => void setQty(item.dishId, nextQty)}
                    />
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

            {preview ? (
              <section
                className="card"
                aria-label="Order preview"
                style={{ borderColor: "var(--brand-soft-border)", background: "var(--brand-soft)", display: "grid", gap: "1rem" }}
              >
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                  <h2>Review &amp; confirm</h2>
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
                    ...(effectiveBudget !== null
                      ? [
                          {
                            label: "Effective ceiling",
                            detail: hasTighterCeiling
                              ? `${inr(effectiveBudget)} (tighter than ${inr(profileBudget!)} profile default)`
                              : inr(effectiveBudget),
                            status: preview.pricing.totalPaise <= effectiveBudget ? ("pass" as const) : ("fail" as const),
                          },
                        ]
                      : []),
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
                  <div>
                    <button type="button" className="btn-dark btn-lg" disabled={busy} onClick={() => void doConfirmHighValue()}>
                      I acknowledge this high-value order (&gt;₹2,000)
                    </button>
                  </div>
                ) : null}
              </section>
            ) : null}
          </div>

          {/* Right column: Sticky Summary + Reachable Confirmation Controls */}
          <aside className="checkout-summary-col" aria-label="Order summary">
            <section className="card" style={{ display: "grid", gap: "0.75rem" }}>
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
                <strong className="tabular" style={{ color: "var(--brand)" }}>{inr(cart.pricing.totalPaise)}</strong>
              </div>

              {effectiveBudget !== null ? (
                <div className="budget-comparison">
                  <strong>
                    Active order ceiling: <span className="tabular">{inr(effectiveBudget)}</span>
                  </strong>
                  <span>
                    {inr(Math.max(0, cart.budget?.remainingBudgetPaise ?? 0))} remaining
                    {hasTighterCeiling ? ` · tighter than ${inr(profileBudget!)} profile default` : " · from your profile"}
                  </span>
                </div>
              ) : null}

              {!preview ? (
                <button type="button" className="btn-lg btn-full" disabled={busy} onClick={() => void doPreview()}>
                  <ShieldCheckIcon size={18} /> {busy ? "Checking safety…" : "Preview order"}
                </button>
              ) : (
                <div style={{ display: "grid", gap: "0.5rem" }}>
                  <button
                    type="button"
                    className="btn-mango btn-lg btn-full"
                    disabled={busy || (preview.requiresHighValueConfirmation && !preview.highValueConfirmed)}
                    onClick={() => void doPlace()}
                  >
                    {busy ? "Placing order…" : `Confirm & place · ${inr(preview.pricing.totalPaise)}`}
                  </button>
                  <button type="button" className="btn-secondary btn-full" disabled={busy} onClick={() => setPreview(null)}>
                    Edit cart
                  </button>
                </div>
              )}
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
