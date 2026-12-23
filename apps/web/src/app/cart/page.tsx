"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { ConstraintProofChips, type ConstraintProof } from "@/components/constraint-proof";

interface CartItem {
  dishId: string;
  name: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
}
interface CartView {
  cart: { id: string; restaurantId: string | null; version: number } | null;
  restaurant: { name: string } | null;
  eta: { etaMinutes: number } | null;
  items: CartItem[];
  pricing: { subtotalPaise: number; deliveryFeePaise: number; taxPaise: number; totalPaise: number; currency: string };
  constraintProof?: ConstraintProof;
}
interface Preview {
  confirmationToken: string;
  expiresAt: string;
  requiresHighValueConfirmation: boolean;
  highValueConfirmed: boolean;
  pricing: CartView["pricing"];
  eta: { etaMinutes: number };
  delivery: Record<string, unknown>;
  constraintProof?: ConstraintProof;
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
    await run(() =>
      apiFetch(`/api/cart/items/${dishId}`, { method: "PATCH", body: JSON.stringify({ quantity }) }),
    );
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

  if (loading) return <p>Loading cart…</p>;
  if (!cart) return <p className="error" role="alert">{error ?? "Cart unavailable"}</p>;

  return (
    <>
      <h1>Your cart</h1>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {cart.items.length === 0 ? (
        <p className="muted">Your cart is empty. <Link href="/restaurants">Browse restaurants</Link></p>
      ) : (
        <>
          <p className="muted">
            From <strong>{cart.restaurant?.name}</strong>
            {cart.eta ? ` · ETA about ${cart.eta.etaMinutes} min` : ""}
          </p>
          <ConstraintProofChips proof={cart.constraintProof} />
          <ul className="clean">
            {cart.items.map((item) => (
              <li key={item.dishId} className="card">
                <strong>{item.name}</strong> — {inr(item.unitPricePaise)} each
                <div aria-label={`Quantity for ${item.name}`}>
                  <button type="button" className="secondary" disabled={busy} onClick={() => void setQty(item.dishId, item.quantity - 1)} aria-label="Decrease quantity">−</button>{" "}
                  <span aria-live="polite">{item.quantity}</span>{" "}
                  <button type="button" className="secondary" disabled={busy} onClick={() => void setQty(item.dishId, item.quantity + 1)} aria-label="Increase quantity">+</button>{" "}
                  <button type="button" className="secondary" disabled={busy} onClick={() => void setQty(item.dishId, 0)}>Remove</button>{" "}
                  = {inr(item.lineTotalPaise)}
                </div>
              </li>
            ))}
          </ul>
          <section className="card" aria-label="Order summary">
            <p>Subtotal: {inr(cart.pricing.subtotalPaise)}</p>
            <p>Delivery fee: {inr(cart.pricing.deliveryFeePaise)} · Tax: {inr(cart.pricing.taxPaise)} <span className="muted">(no fees charged in this simulation)</span></p>
            <p><strong>Total payable: {inr(cart.pricing.totalPaise)}</strong></p>
            <button type="button" className="secondary" disabled={busy} onClick={() => void run(() => apiFetch("/api/cart", { method: "DELETE" }))}>
              Clear cart
            </button>
          </section>

          {!preview ? (
            <p>
              <button type="button" disabled={busy} onClick={() => void doPreview()}>
                {busy ? "Preparing…" : "Preview order"}
              </button>
            </p>
          ) : (
            <section className="card" aria-label="Order preview">
              <h2>Confirm your order</h2>
              <p>Safety checks: passed · ETA about {preview.eta.etaMinutes} min</p>
              <ConstraintProofChips proof={preview.constraintProof} />
              <p>Delivery: {preview.delivery.type === "address" ? `${String(preview.delivery.label ?? "Saved address")} — ${String(preview.delivery.line1 ?? "")}, ${String(preview.delivery.city ?? "")}` : `City: ${String(preview.delivery.city ?? "—")} (no saved street address)`}</p>
              <p><strong>Total payable: {inr(preview.pricing.totalPaise)}</strong></p>
              <p className="muted">This preview expires at {new Date(preview.expiresAt).toLocaleTimeString("en-IN")}. Changing your cart, profile or prices requires a fresh preview.</p>
              {preview.requiresHighValueConfirmation && !preview.highValueConfirmed ? (
                <p>
                  <span className="badge">Orders above ₹2,000 need an extra confirmation</span>{" "}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setError(null);
                      try {
                        const res = await apiFetch<Preview>("/api/cart/preview/high-value-confirmation", {
                          method: "POST",
                          body: JSON.stringify({ confirmationToken: preview.confirmationToken }),
                        });
                        setPreview({ ...preview, highValueConfirmed: true });
                        void res;
                      } catch (err) {
                        setError(err instanceof Error ? err.message : "Could not confirm high-value order");
                        await load();
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    I confirm this high-value order
                  </button>
                </p>
              ) : null}
              <p>
                <button type="button" disabled={busy || (preview.requiresHighValueConfirmation && !preview.highValueConfirmed)} onClick={() => void doPlace()}>
                  {busy ? "Placing…" : "Place order"}
                </button>{" "}
                <button type="button" className="secondary" disabled={busy} onClick={() => setPreview(null)}>
                  Back to cart
                </button>
              </p>
            </section>
          )}
        </>
      )}
    </>
  );
}
