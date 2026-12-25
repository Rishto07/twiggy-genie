"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { getCuisineMedia } from "@/lib/cuisineMedia";
import { DietBadge } from "@/components/ConstraintProof";
import { EmptyState, ErrorBanner, SkeletonCard, Toast } from "@/components/UiPrimitives";
import {
  ClockIcon,
  PlusIcon,
  SearchIcon,
  ShieldCheckIcon,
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
interface ProfileSummary {
  diet?: string | null;
  allergens?: string[];
  budget?: number | null;
  city?: string | null;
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

const QUICK_CHIPS = [
  { label: "Open now", patch: { includeUnavailable: false, sort: "" } },
  { label: "Under ₹300", patch: { maxPriceRupees: "300" } },
  { label: "Jain-friendly", patch: { diet: "jain" } },
  { label: "Fastest ETA", patch: { sort: "eta" } },
  { label: "South Indian", patch: { cuisine: "South Indian" } },
  { label: "North Indian", patch: { cuisine: "North Indian" } },
  { label: "Biryani", patch: { cuisine: "Biryani" } },
];

const DIET_LABELS: Record<string, string> = {
  veg: "Veg",
  jain: "Jain",
  eggetarian: "Egg",
  nonveg: "Non-veg",
};

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

export default function RestaurantsPage() {
  const [results, setResults] = useState<RestaurantResult[]>([]);
  const [profile, setProfile] = useState<ProfileSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState(EMPTY_FILTERS);

  useEffect(() => {
    apiFetch<{ profile?: ProfileSummary | null }>("/api/auth/me")
      .then((me) => setProfile(me.profile ?? null))
      .catch(() => null);
  }, []);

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
    <div style={{ display: "grid", gap: "1.15rem" }}>
      <div className="page-header-row" style={{ marginBottom: 0 }}>
        <div>
          <h1>Explore kitchens</h1>
          <p className="muted small" style={{ marginTop: "0.25rem" }}>
            Cuisine imagery is illustrative. Prices, availability, and safety checks come straight from each kitchen&apos;s menu.
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary btn-sm"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen((v) => !v)}
        >
          <SlidersIcon size={16} /> More filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
        </button>
      </div>

      {/* Persistent Active Safety Rules Bar */}
      {profile ? (
        <div className="genie-profile-strip" role="region" aria-label="Active safety filters">
          <div className="genie-profile-pills">
            <ShieldCheckIcon size={15} />
            <span>Filtering automatically for:</span>
            {profile.diet ? <span className="profile-pill">{DIET_LABELS[profile.diet] ?? profile.diet}</span> : null}
            {profile.allergens?.length ? (
              <span className="profile-pill profile-pill-warn">No {profile.allergens.join(", ")}</span>
            ) : null}
            {profile.budget ? <span className="profile-pill tabular">₹{profile.budget} budget</span> : null}
            {profile.city ? <span className="profile-pill">{profile.city}</span> : null}
          </div>
          <Link href="/profile" className="xs" style={{ fontWeight: 700 }}>
            Edit →
          </Link>
        </div>
      ) : null}

      {/* Search + Quick Cuisine & Filter Chips */}
      <form
        className="card"
        style={{ display: "grid", gap: "0.9rem" }}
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
              placeholder="Search dishes, kitchens, or cuisines (dosa, paneer, biryani…)"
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

        <div className="cuisine-chip-bar" role="group" aria-label="Quick filters">
          {QUICK_CHIPS.map((chip) => {
            const isActive =
              (chip.patch.cuisine && filters.cuisine === chip.patch.cuisine) ||
              (chip.patch.diet && filters.diet === chip.patch.diet) ||
              (chip.patch.maxPriceRupees && filters.maxPriceRupees === chip.patch.maxPriceRupees) ||
              (chip.patch.sort && filters.sort === chip.patch.sort);
            return (
              <button
                key={chip.label}
                type="button"
                className={`chip${isActive ? " active" : ""}`}
                aria-pressed={Boolean(isActive)}
                onClick={() =>
                  setFilters((prev) =>
                    chip.label === "Open now"
                      ? { ...EMPTY_FILTERS, q: prev.q }
                      : {
                          ...prev,
                          ...(isActive
                            ? Object.fromEntries(Object.keys(chip.patch).map((k) => [k, ""]))
                            : chip.patch),
                        },
                  )
                }
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        {filtersOpen ? (
          <div className="grid-filters" style={{ paddingTop: "0.85rem", borderTop: "1px solid var(--line)" }}>
            <div className="field">
              <label htmlFor="f-cuisine">Cuisine</label>
              <input id="f-cuisine" value={filters.cuisine} onChange={set("cuisine")} placeholder="Biryani, South Indian…" />
            </div>
            <div className="field">
              <label htmlFor="f-diet">Stricter diet</label>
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
                <option value="">Recommended</option>
                <option value="rating">Top rated</option>
                <option value="eta">Fastest delivery</option>
                <option value="priceAsc">Price: low to high</option>
                <option value="priceDesc">Price: high to low</option>
              </select>
            </div>
            <label className="checkbox-row" style={{ alignSelf: "end" }}>
              <input type="checkbox" checked={filters.includeUnavailable} onChange={set("includeUnavailable")} />
              <span>Show closed kitchens</span>
            </label>
          </div>
        ) : null}
      </form>

      {error ? <ErrorBanner message={error} onRetry={() => void load()} /> : null}
      {notice ? (
        <Toast
          kind="success"
          message={notice}
          action={
            <Link href="/cart" className="btn btn-sm">
              View cart →
            </Link>
          }
          onDismiss={() => setNotice(null)}
        />
      ) : null}

      {loading ? (
        <div className="discovery-grid">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <SkeletonCard key={n} height={310} />
          ))}
        </div>
      ) : null}

      {!loading && results.length === 0 ? (
        <EmptyState
          icon={<SearchIcon size={22} />}
          title="No matching kitchens"
          description="Try loosening price, spice, or ETA filters. Your dietary and allergen protections remain strictly active."
          actions={
            <button type="button" className="btn-secondary" onClick={() => setFilters(EMPTY_FILTERS)}>
              Reset filters
            </button>
          }
        />
      ) : null}

      {!loading && results.length > 0 ? (
        <>
          <p className="xs muted" role="status">
            Showing {results.length} {results.length === 1 ? "kitchen" : "kitchens"}
          </p>
          <div className="discovery-grid">
            {results.map((r) => {
              const media = getCuisineMedia(r.cuisine);
              const previewDishes = r.dishes.slice(0, 2);
              return (
                <article key={r.id} className="discovery-card">
                  <div className="discovery-banner">
                    <img
                      src={media.src}
                      width={media.width}
                      height={media.height}
                      loading="lazy"
                      decoding="async"
                      alt={media.alt}
                    />
                    <div className="discovery-banner-scrim">
                      <div className="discovery-banner-top">
                        <span className={r.available ? "badge badge-safe" : "badge badge-danger"}>
                          {r.available ? "Open" : "Closed"}
                        </span>
                        <span
                          className="xs"
                          style={{ background: "rgba(19,34,26,0.65)", padding: "0.2rem 0.5rem", borderRadius: 999 }}
                        >
                          ★ {r.rating}
                        </span>
                      </div>
                      <div className="discovery-banner-bottom">
                        <span>{r.cuisine}</span>
                        {r.etaMinutes !== undefined ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "0.22rem" }}>
                            <ClockIcon size={12} /> {r.etaMinutes} min
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="discovery-body">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.5rem" }}>
                      <div style={{ minWidth: 0 }}>
                        <h2 style={{ fontSize: "1.22rem", overflowWrap: "anywhere" }}>{r.name}</h2>
                        <p className="xs muted" style={{ marginTop: "0.15rem", display: "flex", alignItems: "center", gap: "0.35rem" }}>
                          <span>{r.city}</span>
                          <span>·</span>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "0.18rem" }}>
                            <StarIcon size={11} /> {r.rating}
                          </span>
                        </p>
                      </div>
                      <Link href={`/restaurants/${r.id}`} className="btn btn-secondary btn-sm">
                        Menu →
                      </Link>
                    </div>

                    {previewDishes.length > 0 ? (
                      <div className="discovery-dishes">
                        {previewDishes.map((d) => (
                          <div key={d.id} className="discovery-dish-row">
                            <div style={{ minWidth: 0, display: "grid", gap: "0.12rem" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                                <DietBadge vegType={d.vegType} jainFriendly={d.jainFriendly} />
                                <strong className="xs" style={{ overflowWrap: "anywhere" }}>{d.name}</strong>
                              </div>
                              <span className="xs muted tabular">{inr(d.pricePaise)} · Spice {d.spiceLevel}/5</span>
                            </div>
                            {d.suitable && r.available ? (
                              <button type="button" className="btn-soft btn-sm" onClick={() => void addToCart(d)}>
                                <PlusIcon size={13} /> Add
                              </button>
                            ) : (
                              <span className="badge badge-danger">Blocked</span>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      ) : null}
    </div>
  );
}
