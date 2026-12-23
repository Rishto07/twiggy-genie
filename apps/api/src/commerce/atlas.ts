/**
 * ATLAS — transparent ranking + safe trade-off explorer.
 *
 * Two responsibilities:
 *
 * 1. Deterministic ranking: candidates are scored from backend data only
 *    (quality, value, speed, affinity) with human-readable `why` contributions —
 *    never opaque model judgement. Ties break on stable ids so results are
 *    reproducible for tests and evidence.
 *
 * 2. Safe trade-off explorer: when a pick is unavailable (closed restaurant,
 *    unsuitable dish, missing item), return N alternatives that satisfy ALL
 *    hard constraints (diet, allergens, budget, ETA, openness) with explicit
 *    trade-off deltas versus the failed target. Safety is never a trade-off
 *    axis — candidates that violate a hard constraint are excluded before
 *    ranking, and if nothing qualifies the explorer returns an empty list with
 *    a reason instead of a relaxed substitute.
 */
import { asc, eq, inArray } from "drizzle-orm";
import { estimateEta, normalizeAllergens, stricterDiet } from "@tg/domain";
import type { Diet } from "@tg/contracts";
import { dishes, restaurants, type Db } from "@tg/database";
import { getUserContext, type UserContext } from "./context.js";
import { evaluateDish, type DishRow } from "./safety.js";

/** Weights sum to 1. Exposed so tests and docs can verify the scoring. */
export const ATLAS_WEIGHTS = { quality: 0.35, value: 0.25, speed: 0.25, affinity: 0.15 } as const;

export interface AlternativeRequest {
  dishId?: string;
  restaurantId?: string;
  budgetPaise?: number | null;
  maxEtaMinutes?: number | null;
  diet?: Diet | null;
  allergens?: readonly string[];
  city?: string;
  limit?: number;
}

export interface AlternativeTradeOff {
  axis: "price" | "eta" | "rating" | "spice";
  delta: number;
  note: string;
}

export interface Alternative {
  restaurant: { id: string; name: string; city: string; rating: number };
  dish: { id: string; name: string; vegType: string; pricePaise: number; prepMinutes: number; spiceLevel: number };
  atlas: { score: number; why: string[] };
  tradeOffs: AlternativeTradeOff[];
  safetyStatus: "passed";
  hardConstraintsSatisfied: string[];
}

export interface AlternativesResult {
  target: { dishId?: string; restaurantId?: string; reason?: string } | null;
  alternatives: Alternative[];
  /** Present when zero safe candidates exist — the explorer never relaxes constraints. */
  emptyReason?: string;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Rank candidate dishes deterministically. Scores are 0..1; `why` names the
 * dominant contributions so the ranking is auditable.
 */
export function rankAtlasCandidates(
  candidates: {
    dish: DishRow;
    restaurant: typeof restaurants.$inferSelect;
    etaMinutes: number;
    target?: { pricePaise: number; prepMinutes: number; rating: number; spiceLevel: number; cuisine: string } | null;
  }[],
): { dish: DishRow; restaurant: typeof restaurants.$inferSelect; etaMinutes: number; score: number; why: string[] }[] {
  if (candidates.length === 0) return [];
  const prices = candidates.map((c) => c.dish.pricePaise);
  const etas = candidates.map((c) => c.etaMinutes);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const minEta = Math.min(...etas);
  const maxEta = Math.max(...etas);

  const scored = candidates.map((c) => {
    const quality = clamp01(Number(c.dish.rating) / 5);
    const value = maxPrice === minPrice ? 1 : clamp01(1 - (c.dish.pricePaise - minPrice) / (maxPrice - minPrice));
    const speed = maxEta === minEta ? 1 : clamp01(1 - (c.etaMinutes - minEta) / (maxEta - minEta));
    const affinity = c.target ? (c.restaurant.cuisine.toLowerCase() === c.target.cuisine.toLowerCase() ? 1 : 0.35) : 0.7;
    const score =
      quality * ATLAS_WEIGHTS.quality + value * ATLAS_WEIGHTS.value + speed * ATLAS_WEIGHTS.speed + affinity * ATLAS_WEIGHTS.affinity;
    const why: string[] = [];
    if (quality >= 0.8) why.push(`rated ${Number(c.dish.rating).toFixed(1)}/5`);
    if (value >= 0.75) why.push("strong price for this set");
    if (speed >= 0.75) why.push(`fast (${c.etaMinutes} min)`);
    if (affinity >= 1) why.push(`same cuisine (${c.restaurant.cuisine})`);
    if (why.length === 0) why.push("balanced across price, speed and quality");
    return { dish: c.dish, restaurant: c.restaurant, etaMinutes: c.etaMinutes, score: Math.round(score * 1000) / 1000, why };
  });

  scored.sort((a, b) => b.score - a.score || a.dish.sourceId.localeCompare(b.dish.sourceId));
  return scored;
}

/**
 * Restaurant-level ATLAS ranking for search results. Scores are 0..1 with
 * named `atlasWhy` contributions; ties break on source id for determinism.
 */
export function rankRestaurantResults<
  T extends {
    restaurant: { sourceId: string; rating: unknown; cuisine: string };
    matched: { rating: unknown }[];
    eta: { etaMinutes: number };
    minPrice: number;
  },
>(results: T[]): (T & { atlasScore: number; atlasWhy: string[] })[] {
  if (results.length === 0) return [];
  const prices = results.map((r) => r.minPrice);
  const etas = results.map((r) => r.eta.etaMinutes);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const minEta = Math.min(...etas);
  const maxEta = Math.max(...etas);
  const inv = (v: number, lo: number, hi: number) => (hi === lo ? 1 : clamp01(1 - (v - lo) / (hi - lo)));

  const scored = results.map((r) => {
    const avgRating = r.matched.reduce((s, d) => s + Number(d.rating), 0) / Math.max(1, r.matched.length);
    const quality = clamp01(avgRating / 5);
    const value = inv(r.minPrice, minPrice, maxPrice);
    const speed = inv(r.eta.etaMinutes, minEta, maxEta);
    const affinity = 0.7; // no failed target at search level — flat, documented
    const score =
      quality * ATLAS_WEIGHTS.quality + value * ATLAS_WEIGHTS.value + speed * ATLAS_WEIGHTS.speed + affinity * ATLAS_WEIGHTS.affinity;
    const why: string[] = [];
    if (quality >= 0.8) why.push(`avg rated ${avgRating.toFixed(1)}/5`);
    if (value >= 0.75) why.push("lowest prices in this set");
    if (speed >= 0.75) why.push(`fast (${r.eta.etaMinutes} min)`);
    if (why.length === 0) why.push("balanced across price, speed and quality");
    return { ...r, atlasScore: Math.round(score * 1000) / 1000, atlasWhy: why };
  });

  scored.sort((a, b) => b.atlasScore - a.atlasScore || a.restaurant.sourceId.localeCompare(b.restaurant.sourceId));
  return scored;
}

/**
 * Safe trade-off explorer: alternatives for a failed/unavailable pick.
 * Hard constraints are filters, never axes — see module doc.
 */
export async function findSafeAlternatives(db: Db, userId: string, req: AlternativeRequest): Promise<AlternativesResult> {
  const ctx: UserContext = await getUserContext(db, userId);
  const effectiveDiet = stricterDiet(ctx.diet, req.diet ?? null);
  const avoided = normalizeAllergens([...ctx.allergens, ...(req.allergens ?? [])]);
  const city = req.city ?? ctx.city;
  const limit = Math.max(1, Math.min(req.limit ?? 3, 5));
  // Profile budget is a hard constraint unless an explicit (stricter) one is given.
  const budgetPaise = req.budgetPaise !== undefined && req.budgetPaise !== null ? req.budgetPaise : ctx.budgetPaise;

  // Target: the failed pick, if known (may live at a closed restaurant).
  let target: AlternativesResult["target"] = null;
  let targetDish: DishRow | null = null;
  let targetRestaurant: (typeof restaurants.$inferSelect) | null = null;
  if (req.dishId) {
    const [row] = await db.select().from(dishes).where(eq(dishes.sourceId, req.dishId)).limit(1);
    if (row) {
      targetDish = row;
      const [rr] = await db.select().from(restaurants).where(eq(restaurants.sourceId, row.restaurantId)).limit(1);
      targetRestaurant = rr ?? null;
      target = {
        dishId: req.dishId,
        restaurantId: row.restaurantId,
        reason: rr && !rr.isOpen ? "RESTAURANT_CLOSED" : undefined,
      };
    } else {
      target = { dishId: req.dishId, reason: "DISH_NOT_FOUND" };
    }
  } else if (req.restaurantId) {
    const [rr] = await db.select().from(restaurants).where(eq(restaurants.sourceId, req.restaurantId)).limit(1);
    target = { restaurantId: req.restaurantId, reason: rr && !rr.isOpen ? "RESTAURANT_CLOSED" : undefined };
    targetRestaurant = rr ?? null;
  }

  // Candidate pool: open restaurants in scope (never the failed target restaurant's
  // closed branch — closed venues are excluded outright).
  let restaurantRows = await db.select().from(restaurants).where(eq(restaurants.isOpen, true));
  if (city) restaurantRows = restaurantRows.filter((r) => r.city.toLowerCase() === city.toLowerCase());
  const restaurantIds = restaurantRows.map((r) => r.sourceId);
  const pool: DishRow[] =
    restaurantIds.length === 0
      ? []
      : await db
          .select()
          .from(dishes)
          .where(inArray(dishes.restaurantId, restaurantIds))
          .orderBy(asc(dishes.sourceId));

  const targetFacts = targetDish
    ? {
        pricePaise: targetDish.pricePaise,
        prepMinutes: targetDish.prepMinutes,
        rating: Number(targetDish.rating),
        spiceLevel: targetDish.spiceLevel,
        cuisine: targetRestaurant?.cuisine ?? "",
      }
    : null;

  const byId = new Map(restaurantRows.map((r) => [r.sourceId, r]));
  const hardConstraints: string[] = [];
  if (effectiveDiet) hardConstraints.push(`diet:${effectiveDiet}`);
  if (avoided.length > 0) hardConstraints.push(`allergens:${[...avoided].sort().join("+")}`);
  if (budgetPaise != null) hardConstraints.push(`budget:${budgetPaise}`);
  if (req.maxEtaMinutes != null) hardConstraints.push(`eta:${req.maxEtaMinutes}min`);

  const considered: { dish: DishRow; restaurant: typeof restaurants.$inferSelect; etaMinutes: number }[] = [];
  for (const dish of pool) {
    // Never offer the failed dish itself as its own "alternative".
    if (targetDish && dish.sourceId === targetDish.sourceId) continue;
    const restaurant = byId.get(dish.restaurantId);
    if (!restaurant) continue;
    const compat = evaluateDish(ctx, dish, avoided, effectiveDiet);
    if (!compat.suitable) continue;
    if (budgetPaise != null && dish.pricePaise > budgetPaise) continue;
    const eta = estimateEta({
      prepMinutes: dish.prepMinutes,
      restaurant: { lat: Number(restaurant.lat), lng: Number(restaurant.lng) },
      userCoords: ctx.delivery.coords,
      userCity: ctx.city,
    });
    if (req.maxEtaMinutes != null && eta.etaMinutes > req.maxEtaMinutes) continue;
    considered.push({ dish, restaurant, etaMinutes: eta.etaMinutes });
  }

  if (considered.length === 0) {
    return {
      target,
      alternatives: [],
      emptyReason: `No dish in ${city ?? "your area"} satisfies every hard constraint${hardConstraints.length ? ` (${hardConstraints.join(", ")})` : ""}. Constraints were not relaxed.`,
    };
  }

  const ranked = rankAtlasCandidates(
    considered.map((c) => ({ dish: c.dish, restaurant: c.restaurant, etaMinutes: c.etaMinutes, target: targetFacts })),
  ).slice(0, limit);

  const alternatives: Alternative[] = ranked.map((r) => {
    const tradeOffs: AlternativeTradeOff[] = [];
    if (targetDish) {
      const priceDelta = r.dish.pricePaise - targetDish.pricePaise;
      if (priceDelta !== 0) {
        tradeOffs.push({
          axis: "price",
          delta: priceDelta,
          note: priceDelta > 0 ? `₹${priceDelta / 100} more expensive than your pick` : `₹${Math.abs(priceDelta) / 100} cheaper than your pick`,
        });
      }
      const targetEta = targetRestaurant
        ? estimateEta({
            prepMinutes: targetDish.prepMinutes,
            restaurant: { lat: Number(targetRestaurant.lat), lng: Number(targetRestaurant.lng) },
            userCoords: ctx.delivery.coords,
            userCity: ctx.city,
          }).etaMinutes
        : null;
      if (targetEta !== null) {
        const etaDelta = r.etaMinutes - targetEta;
        if (etaDelta !== 0) {
          tradeOffs.push({
            axis: "eta",
            delta: etaDelta,
            note: etaDelta > 0 ? `${etaDelta} min slower` : `${Math.abs(etaDelta)} min faster`,
          });
        }
      }
      const ratingDelta = Math.round((Number(r.dish.rating) - Number(targetDish.rating)) * 10) / 10;
      if (ratingDelta !== 0) {
        tradeOffs.push({ axis: "rating", delta: ratingDelta, note: ratingDelta > 0 ? "better rated" : "lower rated" });
      }
      const spiceDelta = r.dish.spiceLevel - targetDish.spiceLevel;
      if (spiceDelta !== 0) {
        tradeOffs.push({ axis: "spice", delta: spiceDelta, note: spiceDelta > 0 ? "spicier" : "milder" });
      }
    }
    if (tradeOffs.length === 0) tradeOffs.push({ axis: "price", delta: 0, note: "comparable on price, speed and rating" });

    return {
      restaurant: { id: r.restaurant.sourceId, name: r.restaurant.name, city: r.restaurant.city, rating: Number(r.restaurant.rating) },
      dish: {
        id: r.dish.sourceId,
        name: r.dish.name,
        vegType: r.dish.vegType,
        pricePaise: r.dish.pricePaise,
        prepMinutes: r.dish.prepMinutes,
        spiceLevel: r.dish.spiceLevel,
      },
      atlas: { score: r.score, why: r.why },
      tradeOffs,
      safetyStatus: "passed" as const,
      hardConstraintsSatisfied: hardConstraints,
    };
  });

  return { target, alternatives };
}
