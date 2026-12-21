import { normalizeAllergen, normalizeAllergens, type Diet } from "@tg/contracts";

export { normalizeAllergen, normalizeAllergens };
export type { Diet };

export type DishVegType = "veg" | "egg" | "nonveg";

export interface DishSafetyFacts {
  vegType: DishVegType;
  jainFriendly: boolean;
  allergens: readonly string[];
  /** True when the source did not provide allergy information at all. Unknown != safe. */
  allergyInfoUnknown?: boolean;
}

export interface UserSafetyProfile {
  diet: Diet;
  allergens: readonly string[];
}

/**
 * Deterministic dietary compatibility derived from dataset semantics:
 * - veg: only veg_type=veg
 * - jain: only veg_type=veg AND jain_friendly=true (jain dishes are never egg/nonveg in dataset)
 * - eggetarian: veg or egg, never nonveg
 * - nonveg: any dish
 * Egg-containing dishes are therefore never vegetarian/jain.
 */
export function isDietCompatible(diet: Diet, dish: DishSafetyFacts): boolean {
  switch (diet) {
    case "veg":
      return dish.vegType === "veg";
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly === true;
    case "eggetarian":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "nonveg":
      return true;
  }
}

export function allergenConflict(userAllergens: readonly string[], dish: DishSafetyFacts): string[] {
  const user = normalizeAllergens(userAllergens);
  const dishAllergens = normalizeAllergens(dish.allergens);
  return user.filter((a) => dishAllergens.includes(a));
}

/**
 * Conservative allergen policy: a dish with unknown allergy metadata is NOT
 * treated as safe for a user who has any allergen restrictions.
 */
export function isAllergenSafe(userAllergens: readonly string[], dish: DishSafetyFacts): boolean {
  const user = normalizeAllergens(userAllergens);
  if (user.length === 0) return true;
  if (dish.allergyInfoUnknown) return false;
  return allergenConflict(user, dish).length === 0;
}

export function isDishSuitable(profile: UserSafetyProfile, dish: DishSafetyFacts): boolean {
  return isDietCompatible(profile.diet, dish) && isAllergenSafe(profile.allergens, dish);
}

/* ---- Money: integer minor units (paise) only ---- */
export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees) || !Number.isInteger(rupees) || rupees < 0) {
    throw new Error("Rupees must be a non-negative integer");
  }
  return rupees * 100;
}
export function paiseToRupees(paise: number): number {
  assertPaise(paise);
  return paise / 100;
}
export function assertPaise(value: number): void {
  if (!Number.isInteger(value) || value < 0) throw new Error("Amount must be non-negative integer paise");
}
export function cartTotalPaise(items: readonly { unitPricePaise: number; quantity: number }[]): number {
  let total = 0;
  for (const item of items) {
    assertPaise(item.unitPricePaise);
    validateQuantity(item.quantity);
    total += item.unitPricePaise * item.quantity;
    if (!Number.isSafeInteger(total)) throw new Error("Cart total overflow");
  }
  return total;
}
export function isWithinBudget(totalPaise: number, budgetPaise: number | null | undefined): boolean {
  assertPaise(totalPaise);
  if (budgetPaise === null || budgetPaise === undefined) return true;
  assertPaise(budgetPaise);
  return totalPaise <= budgetPaise;
}

/* ---- Quantities & ownership ---- */
export const MAX_LINE_QUANTITY = 99;
export function validateQuantity(quantity: unknown): asserts quantity is number {
  if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_LINE_QUANTITY) {
    throw new Error(`Quantity must be an integer between 1 and ${MAX_LINE_QUANTITY}`);
  }
}
export function isValidQuantity(quantity: unknown): boolean {
  try {
    validateQuantity(quantity);
    return true;
  } catch {
    return false;
  }
}
export function canAccessOwnedResource(resourceUserId: string, authenticatedUserId: string): boolean {
  return typeof resourceUserId === "string" && resourceUserId.length > 0 && resourceUserId === authenticatedUserId;
}
export function assertOwnership(resourceUserId: string, authenticatedUserId: string): void {
  if (!canAccessOwnedResource(resourceUserId, authenticatedUserId)) throw new Error("Forbidden");
}

/* ---- Pricing (no fees/taxes are invented for this simulation) ---- */
export const HIGH_VALUE_THRESHOLD_PAISE = 2000 * 100; // ₹2,000

export interface PricingBreakdown {
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxPaise: number;
  totalPaise: number;
  currency: "INR";
}
export function pricingBreakdown(items: readonly { unitPricePaise: number; quantity: number }[]): PricingBreakdown {
  const subtotalPaise = cartTotalPaise(items);
  return { subtotalPaise, deliveryFeePaise: 0, taxPaise: 0, totalPaise: subtotalPaise, currency: "INR" };
}
export function requiresHighValueConfirmation(totalPaise: number): boolean {
  assertPaise(totalPaise);
  return totalPaise > HIGH_VALUE_THRESHOLD_PAISE;
}

/** Effective ceiling: a request budget may only tighten the profile budget, never raise it. */
export function effectiveBudgetPaise(profileBudgetPaise: number | null | undefined, requestBudgetPaise?: number | null): number | null {
  const candidates = [profileBudgetPaise, requestBudgetPaise].filter((v): v is number => v !== null && v !== undefined);
  if (candidates.length === 0) return null;
  for (const c of candidates) assertPaise(c);
  return Math.min(...candidates);
}

/** Stricter-of-two diet combination: jain < veg < eggetarian < nonveg in permissiveness. */
const DIET_STRICTNESS: Record<Diet, number> = { jain: 0, veg: 1, eggetarian: 2, nonveg: 3 };
export function stricterDiet(a: Diet | null | undefined, b: Diet | null | undefined): Diet | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return DIET_STRICTNESS[a] <= DIET_STRICTNESS[b] ? a : b;
}

/* ---- Delivery ETA: prep + Haversine travel (deterministic) ---- */
export interface LatLng { lat: number; lng: number }
export const CITY_CENTROIDS: Record<string, LatLng> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};
export const URBAN_SPEED_KMH = 25;
export const MIN_TRAVEL_MINUTES = 5;
export const MAX_TRAVEL_MINUTES = 45;
export const DEFAULT_TRAVEL_MINUTES = 15;
export const MIN_ETA_MINUTES = 10;
export const MAX_ETA_MINUTES = 90;

export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const la1 = (a.lat * Math.PI) / 180;
  const la2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export function travelMinutesForDistanceKm(distanceKm: number): number {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) throw new Error("Invalid distance");
  const raw = Math.round((distanceKm / URBAN_SPEED_KMH) * 60);
  return Math.min(MAX_TRAVEL_MINUTES, Math.max(MIN_TRAVEL_MINUTES, raw));
}

export type DistanceSource = "address" | "city_centroid" | "default_estimate";
export interface EtaEstimate {
  etaMinutes: number;
  prepMinutes: number;
  travelMinutes: number;
  distanceKm: number | null;
  distanceSource: DistanceSource;
}
/**
 * ETA = max prep of items + travel. Known coordinates (saved address) beat the
 * city centroid, which beats a fixed default estimate. Same inputs ⇒ same ETA.
 */
export function estimateEta(input: {
  prepMinutes: number;
  restaurant: LatLng;
  userCoords?: LatLng | null;
  userCity?: string | null;
}): EtaEstimate {
  const prep = Math.max(1, Math.round(input.prepMinutes));
  let distanceKm: number | null = null;
  let distanceSource: DistanceSource = "default_estimate";
  let travelMinutes = DEFAULT_TRAVEL_MINUTES;
  if (input.userCoords) {
    distanceKm = haversineKm(input.restaurant, input.userCoords);
    distanceSource = "address";
    travelMinutes = travelMinutesForDistanceKm(distanceKm);
  } else if (input.userCity && CITY_CENTROIDS[input.userCity]) {
    const centroid = CITY_CENTROIDS[input.userCity] as LatLng;
    distanceKm = haversineKm(input.restaurant, centroid);
    distanceSource = "city_centroid";
    travelMinutes = travelMinutesForDistanceKm(distanceKm);
  }
  const etaMinutes = Math.min(MAX_ETA_MINUTES, Math.max(MIN_ETA_MINUTES, prep + travelMinutes));
  return {
    etaMinutes,
    prepMinutes: prep,
    travelMinutes,
    distanceKm: distanceKm === null ? null : Math.round(distanceKm * 100) / 100,
    distanceSource,
  };
}

/* ---- Restaurant availability ---- */
export interface RestaurantAvailabilityFacts {
  isOpen: boolean;
  openHours: string; // e.g. "10:00-23:00" or overnight "18:00-02:00"
}
function parseMinutes(t: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}
export function isRestaurantAvailable(r: RestaurantAvailabilityFacts, at: Date = new Date()): boolean {
  if (!r.isOpen) return false;
  const parts = r.openHours.split("-").map((s) => s.trim());
  if (parts.length !== 2) return false;
  const open = parseMinutes(parts[0] ?? "");
  const close = parseMinutes(parts[1] ?? "");
  if (open === null || close === null) return false; // conservative on unparseable hours
  const now = at.getHours() * 60 + at.getMinutes();
  if (open <= close) return now >= open && now < close;
  return now >= open || now < close; // overnight window
}
