"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { getCuisineMedia } from "@/lib/cuisineMedia";
import { ConstraintProof, DietBadge } from "@/components/ConstraintProof";
import { EmptyState, ErrorBanner, SkeletonCard, Toast } from "@/components/UiPrimitives";
import {
  AlertTriangleIcon,
  BagIcon,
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
interface CartSummary {
  items: { dishId: string; quantity: number }[];
  pricing: { totalPaise: number };
}

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

export default function MenuPage() {
  const params = useParams<{ id: string }>();
  const [menu, setMenu] = useState<MenuResponse | null>(null);
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [category, setCategory] = useState<"all" | "suitable" | "veg" | "jain" | "mild">("all");
  const [search, setSearch] = useState("");

  const refreshCart = useCallback(async () => {
    try {
      setCart(await apiFetch<CartSummary>("/api/cart"));
    } catch {
      setCart(null);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [menuData] = await Promise.all([
        apiFetch<MenuResponse>(`/api/restaurants/${params.id}/menu`),
        refreshCart(),
      ]);
      setMenu(menuData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load menu");
    } finally {
      setLoading(false);
    }
  }, [params.id, refreshCart]);

  useEffect(() => {
    void load();
  }, [load]);

  async function addToCart(dish: Dish) {
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/cart/items", { method: "POST", body: JSON.stringify({ dishId: dish.id, quantity: 1 }) });
      setNotice(`Added ${dish.name} to cart.`);
      await refreshCart();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add to cart");
    }
  }

  if (loading) {
    return (
      <div style={{ display: "grid", gap: "1rem" }}>
        <SkeletonCard height={190} />
        <div className="grid-auto">
          <SkeletonCard height={150} />
          <SkeletonCard height={150} />
        </div>
      </div>
    );
  }

  if (!menu) {
    return (
      <EmptyState
        icon={<AlertTriangleIcon size={22} />}
        title="Menu unavailable"
        description={error ?? "Could not load this restaurant menu."}
        actions={<Link href="/restaurants" className="btn btn-secondary">← All kitchens</Link>}
      />
    );
  }

  const media = getCuisineMedia(menu.restaurant.cuisine);
  const cartItemCount = cart?.items?.reduce((sum, i) => sum + i.quantity, 0) ?? 0;

  const visibleDishes = menu.dishes.filter((d) => {
    if (category === "suitable" && !d.suitable) return false;
    if (category === "veg" && d.vegType !== "veg") return false;
    if (category === "jain" && !d.jainFriendly) return false;
    if (category === "mild" && d.spiceLevel > 2) return false;
    if (search.trim() && !d.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  return (
    <div style={{ display: "grid", gap: "1.15rem", paddingBottom: cartItemCount > 0 ? "4.5rem" : 0 }}>
      <p className="small">
        <Link href="/restaurants">← All kitchens</Link>
      </p>

      <header className="menu-hero">
        <div className="menu-hero-media">
          <img
            src={media.src}
            width={media.width}
            height={media.height}
            fetchPriority="high"
            decoding="async"
            alt={media.alt}
          />
          <div className="menu-hero-overlay">
            <div>
              <h1>{menu.restaurant.name}</h1>
              <p className="small" style={{ color: "rgba(255,255,255,0.9)", marginTop: "0.2rem" }}>
                {menu.restaurant.cuisine} · {menu.restaurant.city}
              </p>
            </div>
            <span className={menu.restaurant.available ? "badge badge-safe" : "badge badge-danger"}>
              {menu.restaurant.available ? "Open" : "Closed"}
            </span>
          </div>
        </div>
        <div className="menu-hero-body">
          <div className="small muted" style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem", alignItems: "center" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", fontWeight: 700, color: "var(--ink)" }}>
              <StarIcon size={14} /> {menu.restaurant.rating}
            </span>
            {menu.restaurant.etaMinutes !== undefined ? (
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem" }}>
                <ClockIcon size={14} /> ETA ~{menu.restaurant.etaMinutes} min
              </span>
            ) : null}
            <span>· {menu.dishes.length} dishes · Illustrative cuisine banner</span>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.7rem", alignItems: "center" }}>
            <div style={{ flex: "1 1 210px" }}>
              <label htmlFor="menu-search" className="sr-only">Filter dishes</label>
              <input
                id="menu-search"
                type="search"
                placeholder="Search dishes on this menu…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="cuisine-chip-bar" role="group" aria-label="Menu categories">
              {(
                [
                  ["all", "All"],
                  ["suitable", "Safe for me"],
                  ["veg", "Veg"],
                  ["jain", "Jain"],
                  ["mild", "Mild (0–2)"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`chip${category === key ? " active" : ""}`}
                  aria-pressed={category === key}
                  onClick={() => setCategory(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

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

      {visibleDishes.length === 0 ? (
        <EmptyState
          icon={<AlertTriangleIcon size={22} />}
          title="No dishes match this filter"
          description="Try switching back to All dishes or clearing your search query."
          actions={
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setCategory("all");
                setSearch("");
              }}
            >
              Show all dishes
            </button>
          }
        />
      ) : (
        <ul className="clean grid-auto">
          {visibleDishes.map((d) => (
            <li
              key={d.id}
              className="card"
              style={{ display: "flex", flexDirection: "column", gap: "0.7rem", justifyContent: "space-between" }}
            >
              <div style={{ display: "grid", gap: "0.45rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.5rem" }}>
                  <div style={{ display: "grid", gap: "0.25rem", minWidth: 0 }}>
                    <DietBadge vegType={d.vegType} jainFriendly={d.jainFriendly} />
                    <h2 style={{ fontSize: "1.1rem", fontFamily: "var(--font-sans)", fontWeight: 700, overflowWrap: "anywhere" }}>
                      {d.name}
                    </h2>
                  </div>
                  <strong className="tabular" style={{ flexShrink: 0, fontSize: "1.05rem", color: "var(--brand)" }}>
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
                <button
                  type="button"
                  className="btn-soft btn-sm"
                  style={{ alignSelf: "flex-start" }}
                  onClick={() => void addToCart(d)}
                >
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
      )}

      {/* Unobtrusive Persistent Cart Summary Dock */}
      {cart && cartItemCount > 0 ? (
        <div className="menu-cart-dock" role="region" aria-label="Cart summary">
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
            <BagIcon size={18} />
            <span className="small" style={{ fontWeight: 700 }}>
              {cartItemCount} {cartItemCount === 1 ? "item" : "items"} ·{" "}
              <span className="tabular">{inr(cart.pricing.totalPaise)}</span>
            </span>
          </div>
          <Link href="/cart" className="btn btn-mango btn-sm">
            Review cart →
          </Link>
        </div>
      ) : null}
    </div>
  );
}
