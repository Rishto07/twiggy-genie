"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { DietBadge } from "@/components/ConstraintProof";
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ClockIcon,
  FlameIcon,
  PlusIcon,
  SearchIcon,
  SlidersIcon,
  StarIcon,
} from "@/components/Icons";

interface Dish {
  id: string;
  name: string;
  pricePaise: number;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  allergyInfoUnknown?: boolean;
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

const EMPTY_FILTERS = {
  q: "",
  cuisine: "",
  diet: "",
  maxPriceRupees: "",
  minRating: "",
  spiceMax: "",
  maxEtaMinutes: "",
  sort: "",
  includeUnavailable: false,
};

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

export default function RestaurantsPage() {
  const [results, setResults] = useState<RestaurantResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState(EMPTY_FILTERS);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(filters)) {
        if (k === "includeUnavailable") {
          if (v) params.set(k, "true");
        } else if (v) {
          params.set(k, String(v));
        }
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
    void load();
  }, [load]);

  async function addToCart(dish: Dish) {
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/cart/items", { method: "POST", body: JSON.stringify({ dishId: dish.id, quantity: 1 }) });
      setNotice(`Added ${dish.name} to your cart.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add to cart");
    }
  }

  const set = (key: keyof typeof filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setFilters((prev) => ({
      ...prev,
      [key]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value,
    }));

  const activeFilterCount = Object.entries(filters).filter(([k, v]) => k !== "q" && Boolean(v)).length;

  return (
    <div style={{ display: "grid", gap: "1.25rem" }}>
      <div className="page-header-row" style={{ marginBottom: 0 }}>
        <div>
          <h1>Restaurants</h1>
          <p className="muted small" style={{ marginTop: "0.3rem" }}>
            Your saved diet and allergen exclusions apply automatically — stricter filters only, never looser.
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary btn-sm"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen((v) => !v)}
        >
          <SlidersIcon size={16} /> Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
        </button>
      </div>

      {/* Search + Collapsible Filters */}
      <form
        className="card"
        style={{ display: "grid", gap: "1rem" }}
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem" }}>
          <div style={{ flex: "1 1 220px", position: "relative" }}>
            <label htmlFor="rest-search" className="sr-only">
              Search dishes or restaurants
            </label>
            <input
              id="rest-search"
              type="search"
              value={filters.q}
              onChange={set("q")}
              placeholder="Search dishes or restaurants (paneer, biryani, dosa…)"
            />
          </div>
          <button type="submit" disabled={loading}>
            <SearchIcon size={16} /> {loading ? "Searching…" : "Search"}
          </button>
          {activeFilterCount > 0 || filters.q ? (
            <button type="button" className="btn-ghost" onClick={() => setFilters(EMPTY_FILTERS)}>
              Reset
            </button>
          ) : null}
        </div>

        {filtersOpen ? (
          <div className="grid-filters" style={{ paddingTop: "0.85rem", borderTop: "1px solid var(--line)" }}>
            <div className="field">
              <label htmlFor="f-cuisine">Cuisine</label>
              <input id="f-cuisine" value={filters.cuisine} onChange={set("cuisine")} placeholder="Biryani, South Indian…" />
            </div>
            <div className="field">
              <label htmlFor="f-diet">Extra diet filter</label>
              <select id="f-diet" value={filters.diet} onChange={set("diet")}>
                <option value="">My profile diet</option>
                <option value="veg">Vegetarian</option>
                <option value="jain">Jain</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="nonveg">Non-vegetarian</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="f-price">Max price (₹)</label>
              <input id="f-price" inputMode="numeric" value={filters.maxPriceRupees} onChange={set("maxPriceRupees")} placeholder="300" />
            </div>
            <div className="field">
              <label htmlFor="f-rating">Min rating</label>
              <input id="f-rating" inputMode="decimal" value={filters.minRating} onChange={set("minRating")} placeholder="4.0" />
            </div>
            <div className="field">
              <label htmlFor="f-spice">Max spice (0–5)</label>
              <input id="f-spice" inputMode="numeric" value={filters.spiceMax} onChange={set("spiceMax")} placeholder="3" />
            </div>
            <div className="field">
              <label htmlFor="f-eta">Max ETA (minutes)</label>
              <input id="f-eta" inputMode="numeric" value={filters.maxEtaMinutes} onChange={set("maxEtaMinutes")} placeholder="30" />
            </div>
            <div className="field">
              <label htmlFor="f-sort">Sort by</label>
              <select id="f-sort" value={filters.sort} onChange={set("sort")}>
                <option value="">Default</option>
                <option value="rating">Top rated</option>
                <option value="eta">Fastest delivery</option>
                <option value="priceAsc">Price: low to high</option>
                <option value="priceDesc">Price: high to low</option>
              </select>
            </div>
            <label className="checkbox-row" style={{ alignSelf: "end" }}>
              <input type="checkbox" checked={filters.includeUnavailable} onChange={set("includeUnavailable")} />
              <span>Show closed restaurants</span>
            </label>
          </div>
        ) : null}
      </form>

      {error ? (
        <div className="alert alert-error" role="alert">
          <AlertTriangleIcon size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="alert-body">{error}</div>
        </div>
      ) : null}

      {notice ? (
        <div className="alert alert-success" role="status">
          <CheckCircleIcon size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="alert-body">
            {notice}{" "}
            <Link href="/cart" style={{ fontWeight: 700, color: "inherit" }}>View cart →</Link>
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="grid-auto">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="skeleton" style={{ height: 220, borderRadius: "var(--r-md)" }} />
          ))}
        </div>
      ) : null}

      {!loading && results.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon">
            <SearchIcon size={22} />
          </span>
          <h2>No matching restaurants</h2>
          <p className="muted small">
            Try relaxing your price, spice, or ETA filters — your dietary and allergen protections remain active.
          </p>
          <button type="button" className="btn-secondary" onClick={() => setFilters(EMPTY_FILTERS)}>
            Reset filters
          </button>
        </div>
      ) : null}

      {!loading && results.length > 0 ? (
        <div style={{ display: "grid", gap: "1rem" }}>
          {results.map((r) => (
            <article key={r.id} className="card card-interactive" style={{ display: "grid", gap: "1rem" }}>
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem" }}>
                <div style={{ display: "grid", gap: "0.25rem", minWidth: 0 }}>
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" }}>
                    <h2 style={{ fontSize: "1.35rem" }}>{r.name}</h2>
                    {!r.available ? <span className="badge badge-danger">Closed</span> : <span className="badge badge-safe">Open</span>}
                  </div>
                  <p className="small muted" style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
                    <span>{r.cuisine}</span>
                    <span>· {r.city}</span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "0.2rem", fontWeight: 650, color: "var(--ink)" }}>
                      <StarIcon size={13} /> {r.rating}
                    </span>
                    {r.etaMinutes !== undefined ? (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "0.2rem" }}>
                        <ClockIcon size={13} /> {r.etaMinutes} min
                        {r.eta?.distanceSource === "city_centroid" ? " (est.)" : ""}
                      </span>
                    ) : null}
                  </p>
                </div>
                <Link href={`/restaurants/${r.id}`} className="btn btn-secondary btn-sm">
                  Full menu →
                </Link>
              </div>

              {r.dishes.length > 0 ? (
                <ul className="clean" style={{ display: "grid", gap: "0.6rem" }}>
                  {r.dishes.map((d) => (
                    <li
                      key={d.id}
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "0.65rem",
                        padding: "0.7rem 0.85rem",
                        border: "1px solid var(--line)",
                        borderRadius: "var(--r-sm)",
                        background: "var(--bg)",
                      }}
                    >
                      <div style={{ display: "grid", gap: "0.25rem", minWidth: 0, flex: "1 1 200px" }}>
                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" }}>
                          <DietBadge vegType={d.vegType} jainFriendly={d.jainFriendly} />
                          <strong className="small" style={{ overflowWrap: "anywhere" }}>{d.name}</strong>
                          <span className="small tabular" style={{ fontWeight: 700 }}>{inr(d.pricePaise)}</span>
                        </div>
                        <div className="xs muted" style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "0.2rem" }}>
                            <FlameIcon size={11} /> Spice {d.spiceLevel}/5
                          </span>
                          <span>· {d.prepMinutes} min prep</span>
                          <span>
                            ·{" "}
                            {d.allergyInfoUnknown
                              ? "Allergens unknown"
                              : d.allergens.length
                                ? `Allergens: ${d.allergens.join(", ")}`
                                : "No listed allergens"}
                          </span>
                        </div>
                      </div>

                      {d.suitable && r.available ? (
                        <button type="button" className="btn-soft btn-sm" onClick={() => void addToCart(d)}>
                          <PlusIcon size={14} /> Add
                        </button>
                      ) : (
                        <span className="badge badge-danger">
                          {!r.available ? "Unavailable" : d.rejectionReasons?.[0]?.message ?? "Incompatible"}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : null}
            </article>
          ))}
        </div>
      ) : null}
    </div>
  );
}
