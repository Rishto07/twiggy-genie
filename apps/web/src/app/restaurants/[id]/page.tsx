"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { apiFetch } from "@/lib/api";

interface Dish {
  id: string;
  name: string;
  pricePaise: number;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  allergyInfoUnknown: boolean;
  prepMinutes: number;
  rating: number;
  dietCompatible: boolean;
  allergenSafe: boolean;
  suitable: boolean;
  rejectionReasons?: { code: string; message: string }[];
}
interface MenuResponse {
  restaurant: { id: string; name: string; cuisine: string; city: string; rating: number; available: boolean; etaMinutes?: number };
  dishes: Dish[];
}

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

export default function MenuPage() {
  const params = useParams<{ id: string }>();
  const [menu, setMenu] = useState<MenuResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setMenu(await apiFetch<MenuResponse>(`/api/restaurants/${params.id}/menu`));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load menu");
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function addToCart(dish: Dish) {
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/cart/items", { method: "POST", body: JSON.stringify({ dishId: dish.id, quantity: 1 }) });
      setNotice(`Added ${dish.name} to cart.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add to cart");
    }
  }

  if (loading) return <p>Loading menu…</p>;
  if (!menu) return <p className="error" role="alert">{error ?? "Menu unavailable"}</p>;

  return (
    <>
      <p><Link href="/restaurants">← All restaurants</Link></p>
      <h1>{menu.restaurant.name}</h1>
      <p className="muted">
        {menu.restaurant.cuisine} · {menu.restaurant.city} · ★ {menu.restaurant.rating}
        {menu.restaurant.etaMinutes !== undefined ? ` · ETA about ${menu.restaurant.etaMinutes} min` : ""}
        {!menu.restaurant.available ? " · Closed — cannot accept orders" : ""}
      </p>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice} <Link href="/cart">View cart</Link></p> : null}
      <ul className="clean">
        {menu.dishes.map((d) => (
          <li key={d.id} className="card">
            <strong>{d.name}</strong> — {inr(d.pricePaise)}
            <div className="muted">
              {d.vegType}{d.jainFriendly ? " · jain-friendly" : ""} · spice {d.spiceLevel}/5 · prep {d.prepMinutes} min · ★ {d.rating}
              <br />
              {d.allergyInfoUnknown
                ? "Allergen information unknown — treated as unsafe if you have allergen restrictions."
                : d.allergens.length
                  ? `Allergens: ${d.allergens.join(", ")}`
                  : "No allergens listed in catalogue."}
            </div>
            {d.suitable && menu.restaurant.available ? (
              <button type="button" className="secondary" onClick={() => void addToCart(d)}>Add to cart</button>
            ) : (
              <span className="badge" role="note">
                {!menu.restaurant.available ? "Unavailable" : d.rejectionReasons?.map((r) => r.message).join("; ") ?? "Incompatible with your profile"}
              </span>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
