import type { CompiledIntent } from "./compiler.js";

export type TerminalOutcome =
  | "COMPLETED"
  | "AWAITING_CONFIRMATION"
  | "NEEDS_CLARIFICATION"
  | "NO_FEASIBLE_MATCH"
  | "SAFETY_REFUSAL"
  | "RECOVERABLE_ERROR";

export interface CandidateDish {
  id: string;
  name: string;
  restaurantId: string;
  restaurantName: string;
  cuisine: string;
  pricePaise: number;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  allergyInfoUnknown: boolean;
  rating: number;
  etaMinutes: number | null;
  available: boolean;
  suitable: boolean;
  score: number;
}

export interface PlanResult {
  candidate: CandidateDish | null;
  alternatives: CandidateDish[];
  restaurantMismatch: boolean;
  reason?: string;
}

/**
 * Deterministic constrained candidate planner.
 * Never selects incompatible, unavailable, or unknown-allergen-risk dishes.
 * Never silently substitutes a different restaurant when the user named one.
 */
export function selectFeasibleCandidate(
  searchResult: Record<string, unknown>,
  intent: CompiledIntent,
  opts: {
    effectiveBudgetPaise: number | null;
    maxEtaMinutes: number | null;
    hasAllergenRestrictions: boolean;
  },
): PlanResult {
  const rawRestaurants = (searchResult.restaurants as Record<string, unknown>[] | undefined) ?? [];

  // Explicit restaurant name check — never silently substitute a different restaurant!
  let matchingRestaurants = rawRestaurants;
  if (intent.restaurantName) {
    const target = intent.restaurantName.toLowerCase();
    matchingRestaurants = rawRestaurants.filter((r) => String(r.name ?? "").toLowerCase().includes(target));
    if (matchingRestaurants.length === 0) {
      return {
        candidate: null,
        alternatives: [],
        restaurantMismatch: true,
        reason: `I couldn't find a restaurant named "${intent.restaurantName}" in your city.`,
      };
    }
  }

  const all: CandidateDish[] = [];
  const rejectedReasons = new Set<string>();

  for (const r of matchingRestaurants) {
    const available = r.available !== false;
    const etaMinutes = typeof r.etaMinutes === "number" ? r.etaMinutes : null;
    const rName = String(r.name ?? "");
    const rCuisine = String(r.cuisine ?? "");
    const rId = String(r.id ?? "");
    const dishes = (r.dishes as Record<string, unknown>[] | undefined) ?? [];

    for (const d of dishes) {
      if (!available) {
        rejectedReasons.add("restaurant closed");
        continue;
      }
      if (d.suitable === false) {
        rejectedReasons.add("diet or allergen restriction");
        continue;
      }
      const allergyUnknown = d.allergyInfoUnknown === true;
      if (opts.hasAllergenRestrictions && allergyUnknown) {
        rejectedReasons.add("unknown allergen metadata");
        continue;
      }
      const pricePaise = Number(d.pricePaise ?? 0);
      const lineTotalPaise = pricePaise * intent.quantity;
      if (opts.effectiveBudgetPaise !== null && lineTotalPaise > opts.effectiveBudgetPaise) {
        rejectedReasons.add(`total exceeds ₹${Math.round(opts.effectiveBudgetPaise / 100)} budget`);
        continue;
      }
      if (opts.maxEtaMinutes !== null && etaMinutes !== null && etaMinutes > opts.maxEtaMinutes) {
        rejectedReasons.add(`ETA exceeds ${opts.maxEtaMinutes} min`);
        continue;
      }
      const spiceLevel = Number(d.spiceLevel ?? 0);
      if (intent.spiceMin !== null && spiceLevel < intent.spiceMin) {
        rejectedReasons.add(`spice level below ${intent.spiceMin}`);
        continue;
      }
      if (intent.spiceMax !== null && spiceLevel > intent.spiceMax) {
        rejectedReasons.add(`spice level above ${intent.spiceMax}`);
        continue;
      }

      const nameLower = String(d.name ?? "").toLowerCase();
      const cuisineLower = rCuisine.toLowerCase();
      let score = Number(d.rating ?? 0) * 10;
      if (intent.cuisine && cuisineLower.includes(intent.cuisine)) score += 20;
      for (const kw of intent.dishKeywords) {
        if (nameLower.includes(kw)) score += 18;
        else if (cuisineLower.includes(kw)) score += 8;
      }
      if (etaMinutes !== null) score += Math.max(0, 40 - etaMinutes) * 0.25;
      if (opts.effectiveBudgetPaise !== null) score += 5;

      all.push({
        id: String(d.id ?? ""),
        name: String(d.name ?? ""),
        restaurantId: String(d.restaurantId ?? rId),
        restaurantName: rName,
        cuisine: rCuisine,
        pricePaise,
        vegType: String(d.vegType ?? "veg"),
        jainFriendly: Boolean(d.jainFriendly),
        spiceLevel,
        allergens: Array.isArray(d.allergens) ? (d.allergens as string[]) : [],
        allergyInfoUnknown: allergyUnknown,
        rating: Number(d.rating ?? 0),
        etaMinutes,
        available,
        suitable: true,
        score,
      });
    }
  }

  all.sort((a, b) => b.score - a.score);
  if (all.length === 0) {
    const details = rejectedReasons.size ? [...rejectedReasons].join(", ") : "no matching menu items found";
    return {
      candidate: null,
      alternatives: [],
      restaurantMismatch: false,
      reason: `No meal satisfies all active constraints (${details}).`,
    };
  }

  return {
    candidate: all[0]!,
    alternatives: all.slice(1, 4),
    restaurantMismatch: false,
  };
}

export function verifyTaskCompletion(input: {
  intent: CompiledIntent;
  hasPendingPreview: boolean;
  cartItemCount: number;
  clarificationAsked: boolean;
  refusalIssued: boolean;
  orderPlaced: boolean;
}): TerminalOutcome {
  if (input.hasPendingPreview) return "AWAITING_CONFIRMATION";
  if (input.clarificationAsked) return "NEEDS_CLARIFICATION";
  if (input.refusalIssued) return "SAFETY_REFUSAL";
  if (input.orderPlaced) return "COMPLETED";
  if (input.intent.wantsDraftCart && input.cartItemCount === 0) return "NO_FEASIBLE_MATCH";
  return "COMPLETED";
}
