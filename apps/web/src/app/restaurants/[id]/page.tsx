"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { ConstraintProof, DietBadge } from "@/components/ConstraintProof";
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ClockIcon,
  FlameIcon,
  PlusIcon,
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
  allergyInfoUnknown: boolean;
  prepMinutes: number;
  rating: number;
  dietCompatible: boolean;
  allergenSafe: boolean;
  suitable: boolean;
  rejectionReasons?: { code: string; message: string }[];
}
interface MenuResponse {
  restaurant: {
    id: string;
    name: string;
    cuisine: string;
    city: string;
    rating: number;
    available: boolean;
    etaMinutes?: number;
  };
  dishes: Dish[];
}

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

export default function MenuPage() {
  const params = useParams<{ id: string }>();
  const [menu, setMenu] = useState<MenuResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [onlySuitable, setOnlySuitable] = useState(false);
  const [search, setSearch] = useState("");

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

  if (loading) {
    return (
      <div style={{ display: "grid", gap: "1rem" }}>
        <div className="skeleton" style={{ height: 48, width: "50%" }} />
        <div className="skeleton" style={{ height: 140 }} />
        <div className="skeleton" style={{ height: 140 }} />
      </div>
    );
  }

  if (!menu) {
    return (
      <div className="empty-state" role="alert">
        <span className="empty-icon" style={{ background: "var(--danger-soft)", color: "var(--danger)" }}>
          <AlertTriangleIcon size={22} />
        </span>
        <h2>Menu unavailable</h2>
        <p className="muted small">{error ?? "Could not load this restaurant menu."}</p>
        <Link href="/restaurants" className="btn btn-secondary">← All restaurants</Link>
      </div>
    );
  }

  const visibleDishes = menu.dishes.filter((d) => {
    if (onlySuitable && !d.suitable) return false;
    if (search.trim() && !d.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  return (
    <div style={{ display: "grid", gap: "1.25rem" }}>
      <p className="small">
        <Link href="/restaurants">← All restaurants</Link>
      </p>

      <header className="card" style={{ display: "grid", gap: "0.65rem" }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.6rem" }}>
          <h1>{menu.restaurant.name}</h1>
          {menu.restaurant.available ? (
            <span className="badge badge-safe">Open</span>
          ) : (
            <span className="badge badge-danger">Closed — not accepting orders</span>
          )}
        </div>
        <p className="muted small" style={{ display: "flex", flexWrap: "wrap", gap: "0.65rem", alignItems: "center" }}>
          <span>{menu.restaurant.cuisine}</span>
          <span>· {menu.restaurant.city}</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "0.2rem", fontWeight: 650, color: "var(--ink)" }}>
            <StarIcon size={14} /> {menu.restaurant.rating}
          </span>
          {menu.restaurant.etaMinutes !== undefined ? (
            <span style={{ display: "inline-flex", alignItems: "center", gap: "0.2rem" }}>
              <ClockIcon size={14} /> ETA ~{menu.restaurant.etaMinutes} min
            </span>
          ) : null}
        </p>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem", alignItems: "center", paddingTop: "0.5rem", borderTop: "1px solid var(--line)" }}>
          <div style={{ flex: "1 1 200px" }}>
            <label htmlFor="menu-search" className="sr-only">Filter dishes</label>
            <input
              id="menu-search"
              type="search"
              placeholder="Filter dishes by name…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <label className="checkbox-row">
            <input type="checkbox" checked={onlySuitable} onChange={(e) => setOnlySuitable(e.target.checked)} />
            <span>Show compatible dishes only</span>
          </label>
        </div>
      </header>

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
            {notice} <Link href="/cart" style={{ fontWeight: 700, color: "inherit" }}>View cart →</Link>
          </div>
        </div>
      ) : null}

      <ul className="clean grid-auto">
        {visibleDishes.map((d) => (
          <li key={d.id} className="card" style={{ display: "flex", flexDirection: "column", gap: "0.75rem", justifyContent: "space-between" }}>
            <div style={{ display: "grid", gap: "0.45rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.5rem" }}>
                <div style={{ display: "grid", gap: "0.25rem", minWidth: 0 }}>
                  <DietBadge vegType={d.vegType} jainFriendly={d.jainFriendly} />
                  <h2 style={{ fontSize: "1.12rem", fontFamily: "var(--font-sans)", fontWeight: 700, overflowWrap: "anywhere" }}>
                    {d.name}
                  </h2>
                </div>
                <strong className="tabular" style={{ flexShrink: 0, fontSize: "1.05rem" }}>
                  {inr(d.pricePaise)}
                </strong>
              </div>

              <div className="xs muted" style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "0.2rem" }}>
                  <FlameIcon size={12} /> Spice {d.spiceLevel}/5
                </span>
                <span>· {d.prepMinutes} min prep</span>
                <span>· ★ {d.rating}</span>
              </div>

              <ConstraintProof
                compact
                title={`${d.name} compatibility`}
                rows={[
                  {
                    label: "Diet",
                    detail: d.dietCompatible ? "Compatible" : "Blocked",
                    status: d.dietCompatible ? "pass" : "fail",
                  },
                  {
                    label: "Allergens",
                    detail: d.allergyInfoUnknown
                      ? "Unknown metadata"
                      : d.allergens.length
                        ? d.allergens.join(", ")
                        : "None listed",
                    status: !d.allergenSafe ? "fail" : d.allergyInfoUnknown ? "warn" : "pass",
                  },
                ]}
              />
            </div>

            {d.suitable && menu.restaurant.available ? (
              <button type="button" className="btn-soft btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => void addToCart(d)}>
                <PlusIcon size={14} /> Add to cart
              </button>
            ) : (
              <span className="badge badge-danger" role="note" style={{ alignSelf: "flex-start", whiteSpace: "normal" }}>
                {!menu.restaurant.available
                  ? "Unavailable — restaurant closed"
                  : d.rejectionReasons?.map((r) => r.message).join("; ") ?? "Incompatible with your profile"}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
