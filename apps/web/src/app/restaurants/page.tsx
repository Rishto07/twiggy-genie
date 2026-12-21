"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, getStoredToken } from "@/lib/api";

interface Dish {
  id: string;
  name: string;
  pricePaise: number;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  prepMinutes: number;
  rating: number;
  suitable: boolean;
  rejectionReasons?: { code: string; message: string }[];
}
interface RestaurantResult {
  id: string;
  name: string;
  cuisine: string;
  city: string;
  rating: number;
  available: boolean;
  etaMinutes?: number;
  eta?: { distanceKm: number | null; distanceSource: string };
  dishes: Dish[];
}

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

export default function RestaurantsPage() {
  const [results, setResults] = useState<RestaurantResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filters, setFilters] = useState({
    q: "", cuisine: "", diet: "", maxPriceRupees: "", minRating: "", spiceMax: "", maxEtaMinutes: "", includeUnavailable: false,
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(filters)) {
        if (k === "includeUnavailable") {
          if (v) params.set(k, "true");
        } else if (v) params.set(k, String(v));
      }
      const qs = params.toString();
      const data = await apiFetch<{ restaurants: RestaurantResult[] }>(`/api/restaurants${qs ? `?${qs}` : ""}`);
      setResults(data.restaurants);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load restaurants");
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    if (!getStoredToken()) {
      setLoading(false);
      setError("Please log in to browse restaurants with your dietary profile applied.");
      return;
    }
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

  const set = (key: keyof typeof filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setFilters((prev) => ({ ...prev, [key]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value }));

  return (
    <>
      <h1>Restaurants</h1>
      <p className="muted">Your saved dietary profile is applied automatically — stricter filters only, never looser.</p>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <div className="grid">
          <label>Search dishes <input value={filters.q} onChange={set("q")} placeholder="paneer, biryani…" /></label>
          <label>Cuisine <input value={filters.cuisine} onChange={set("cuisine")} placeholder="Biryani" /></label>
          <label>
            Extra diet filter
            <select value={filters.diet} onChange={set("diet")}>
              <option value="">My profile diet</option>
              <option value="veg">Vegetarian</option>
              <option value="jain">Jain</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-vegetarian</option>
            </select>
          </label>
          <label>Max price (₹) <input inputMode="numeric" value={filters.maxPriceRupees} onChange={set("maxPriceRupees")} placeholder="300" /></label>
          <label>Min rating <input inputMode="decimal" value={filters.minRating} onChange={set("minRating")} placeholder="4" /></label>
          <label>Max spice (0–5) <input inputMode="numeric" value={filters.spiceMax} onChange={set("spiceMax")} placeholder="3" /></label>
          <label>Max ETA (minutes) <input inputMode="numeric" value={filters.maxEtaMinutes} onChange={set("maxEtaMinutes")} placeholder="30" /></label>
          <label>
            <span>
              <input type="checkbox" checked={filters.includeUnavailable} onChange={set("includeUnavailable")} /> Show closed restaurants
            </span>
          </label>
        </div>
        <button type="submit" disabled={loading}>{loading ? "Searching…" : "Search"}</button>
      </form>

      {error ? <p className="error" role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice} <Link href="/cart">View cart</Link></p> : null}
      {loading ? <p>Loading restaurants…</p> : null}
      {!loading && results.length === 0 ? <p className="muted">No restaurants match those filters with your dietary profile.</p> : null}

      {results.map((r) => (
        <section key={r.id} className="card" aria-label={`${r.name} menu preview`}>
          <h2>
            {r.name} {!r.available ? <span className="badge">Closed</span> : null}
          </h2>
          <p className="muted">
            {r.cuisine} · {r.city} · ★ {r.rating}
            {r.etaMinutes !== undefined ? ` · ETA ${r.etaMinutes} min${r.eta?.distanceSource === "city_centroid" ? " (estimated from city)" : ""}` : ""}
          </p>
          <ul className="clean">
            {r.dishes.map((d) => (
              <li key={d.id}>
                <strong>{d.name}</strong> — {inr(d.pricePaise)} · {d.vegType}
                {d.jainFriendly ? " · jain-friendly" : ""} · spice {d.spiceLevel}/5 · prep {d.prepMinutes} min
                {d.allergens.length ? ` · allergens: ${d.allergens.join(", ")}` : " · no listed allergens"}
                {" · "}
                {d.suitable && r.available ? (
                  <button type="button" className="secondary" onClick={() => void addToCart(d)}>Add</button>
                ) : (
                  <span className="badge">{!r.available ? "Unavailable" : (d.rejectionReasons?.[0]?.message ?? "Incompatible")}</span>
                )}
              </li>
            ))}
          </ul>
          <p><Link href={`/restaurants/${r.id}`}>Full menu</Link></p>
        </section>
      ))}
    </>
  );
}
