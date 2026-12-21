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
