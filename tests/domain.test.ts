import { describe, expect, it } from "vitest";
import {
  allergenConflict, canAccessOwnedResource, cartTotalPaise, effectiveBudgetPaise, estimateEta,
  haversineKm, isAllergenSafe, isDietCompatible, isDishSuitable, isRestaurantAvailable,
  isValidQuantity, isWithinBudget, normalizeAllergen, normalizeAllergens, paiseToRupees,
  pricingBreakdown, requiresHighValueConfirmation, rupeesToPaise, stricterDiet, travelMinutesForDistanceKm,
  type DishSafetyFacts,
} from "@tg/domain";

const dish = (over: Partial<DishSafetyFacts>): DishSafetyFacts => ({
  vegType: "veg", jainFriendly: false, allergens: [], ...over,
});

describe("dietary compatibility", () => {
  it("veg user: only veg dishes", () => {
    expect(isDietCompatible("veg", dish({ vegType: "veg" }))).toBe(true);
    expect(isDietCompatible("veg", dish({ vegType: "egg" }))).toBe(false);
    expect(isDietCompatible("veg", dish({ vegType: "nonveg" }))).toBe(false);
  });
  it("jain user: only jain-friendly veg dishes", () => {
    expect(isDietCompatible("jain", dish({ vegType: "veg", jainFriendly: true }))).toBe(true);
    expect(isDietCompatible("jain", dish({ vegType: "veg", jainFriendly: false }))).toBe(false);
    expect(isDietCompatible("jain", dish({ vegType: "egg", jainFriendly: true }))).toBe(false);
  });
  it("eggetarian user: veg and egg, never nonveg", () => {
    expect(isDietCompatible("eggetarian", dish({ vegType: "veg" }))).toBe(true);
    expect(isDietCompatible("eggetarian", dish({ vegType: "egg" }))).toBe(true);
    expect(isDietCompatible("eggetarian", dish({ vegType: "nonveg" }))).toBe(false);
  });
  it("nonveg user: any dish", () => {
    expect(isDietCompatible("nonveg", dish({ vegType: "nonveg" }))).toBe(true);
    expect(isDietCompatible("nonveg", dish({ vegType: "egg" }))).toBe(true);
    expect(isDietCompatible("nonveg", dish({ vegType: "veg" }))).toBe(true);
  });
});

describe("allergen normalization and matching", () => {
  it("normalizes aliases and case/spacing", () => {
    expect(normalizeAllergen(" Peanuts ")).toBe("peanut");
    expect(normalizeAllergen("Tree Nuts")).toBe("tree_nut");
    expect(normalizeAllergens(["PEANUT", "peanuts", "Dairy"])).toEqual(["peanut", "dairy"]);
  });
  it("detects conflicts after normalization", () => {
    expect(isAllergenSafe(["peanuts"], dish({ allergens: ["peanut"] }))).toBe(false);
    expect(isAllergenSafe(["peanuts"], dish({ allergens: ["dairy"] }))).toBe(true);
    expect(allergenConflict(["tree_nut"], dish({ allergens: ["tree_nut"] }))).toEqual(["tree_nut"]);
  });
  it("unknown allergy info is unsafe for restricted users, safe when no restrictions", () => {
    const unknown = dish({ allergens: [], allergyInfoUnknown: true });
    expect(isAllergenSafe(["peanut"], unknown)).toBe(false);
    expect(isAllergenSafe([], unknown)).toBe(true);
  });
  it("combined suitability requires diet + allergen pass", () => {
    expect(isDishSuitable({ diet: "jain", allergens: ["gluten"] }, dish({ vegType: "veg", jainFriendly: true, allergens: [] }))).toBe(true);
    expect(isDishSuitable({ diet: "jain", allergens: ["gluten"] }, dish({ vegType: "veg", jainFriendly: true, allergens: ["gluten"] }))).toBe(false);
  });
});

describe("money and quantities", () => {
  it("integer paise conversion", () => {
    expect(rupeesToPaise(500)).toBe(50000);
    expect(paiseToRupees(50050)).toBe(500.5);
    expect(() => rupeesToPaise(10.5)).toThrow();
    expect(() => rupeesToPaise(-1)).toThrow();
  });
  it("cart totals are integer paise and budget-checked", () => {
    expect(cartTotalPaise([{ unitPricePaise: 15000, quantity: 2 }, { unitPricePaise: 9999, quantity: 1 }])).toBe(39999);
    expect(isWithinBudget(39999, 40000)).toBe(true);
    expect(isWithinBudget(40001, 40000)).toBe(false);
    expect(isWithinBudget(40001, null)).toBe(true);
  });
  it("rejects invalid quantities", () => {
    for (const q of [0, -1, 1.5, 100, "2", null, undefined, NaN]) {
      expect(isValidQuantity(q)).toBe(false);
    }
    expect(isValidQuantity(1)).toBe(true);
    expect(isValidQuantity(99)).toBe(true);
  });
});

describe("ownership and availability", () => {
  it("ownership is exact-match only", () => {
    expect(canAccessOwnedResource("u1", "u1")).toBe(true);
    expect(canAccessOwnedResource("u1", "u2")).toBe(false);
    expect(canAccessOwnedResource("", "")).toBe(false);
  });
  it("closed restaurants are unavailable; overnight hours handled", () => {
    const at = (h: number) => new Date(2026, 0, 1, h, 0);
    expect(isRestaurantAvailable({ isOpen: false, openHours: "10:00-23:00" }, at(12))).toBe(false);
    expect(isRestaurantAvailable({ isOpen: true, openHours: "10:00-23:00" }, at(12))).toBe(true);
    expect(isRestaurantAvailable({ isOpen: true, openHours: "10:00-23:00" }, at(2))).toBe(false);
    expect(isRestaurantAvailable({ isOpen: true, openHours: "18:00-02:00" }, at(23))).toBe(true);
    expect(isRestaurantAvailable({ isOpen: true, openHours: "18:00-02:00" }, at(1))).toBe(true);
    expect(isRestaurantAvailable({ isOpen: true, openHours: "garbage" }, at(12))).toBe(false);
  });
});

describe("ETA engine", () => {
  const puneRestaurant = { lat: 18.5204, lng: 73.8567 }; // Pune centroid itself
  it("haversine: zero for identical points, known city distance approx", () => {
    expect(haversineKm(puneRestaurant, puneRestaurant)).toBe(0);
    const d = haversineKm({ lat: 18.5204, lng: 73.8567 }, { lat: 18.6298, lng: 73.8633 }); // ~12.2km
    expect(d).toBeGreaterThan(11);
    expect(d).toBeLessThan(13.5);
  });
  it("travel minutes use 25 km/h clamped to [5,45]", () => {
    expect(travelMinutesForDistanceKm(0)).toBe(5);
    expect(travelMinutesForDistanceKm(25)).toBe(45); // 60 raw clamps to 45... 25km@25kmh=60 -> 45
    expect(travelMinutesForDistanceKm(10)).toBe(24);
    expect(travelMinutesForDistanceKm(1000)).toBe(45);
  });
  it("known coords beat city centroid; city beats default; total clamped [10,90]", () => {
    const withCoords = estimateEta({ prepMinutes: 15, restaurant: puneRestaurant, userCoords: { lat: 18.5204, lng: 73.8567 }, userCity: "Mumbai" });
    expect(withCoords.distanceSource).toBe("address");
    expect(withCoords.distanceKm).toBe(0);
    expect(withCoords.etaMinutes).toBe(20); // 15 prep + 5 min travel
    const withCity = estimateEta({ prepMinutes: 15, restaurant: puneRestaurant, userCity: "Pune" });
    expect(withCity.distanceSource).toBe("city_centroid");
    const withDefault = estimateEta({ prepMinutes: 15, restaurant: puneRestaurant, userCity: "Nowhere" });
    expect(withDefault).toMatchObject({ distanceSource: "default_estimate", travelMinutes: 15, etaMinutes: 30, distanceKm: null });
    const huge = estimateEta({ prepMinutes: 500, restaurant: puneRestaurant, userCity: "Pune" });
    expect(huge.etaMinutes).toBe(90);
    expect(estimateEta({ prepMinutes: 1, restaurant: puneRestaurant, userCity: "Pune" }).etaMinutes).toBeGreaterThanOrEqual(10);
  });
  it("identical inputs give identical ETA (deterministic)", () => {
    const input = { prepMinutes: 20, restaurant: { lat: 19.076, lng: 72.8777 }, userCity: "Mumbai" };
    expect(estimateEta(input)).toEqual(estimateEta(input));
  });
});

describe("pricing & budget policy", () => {
  it("breakdown: zero invented fees, total = subtotal, INR", () => {
    expect(pricingBreakdown([{ unitPricePaise: 25000, quantity: 2 }])).toEqual({
      subtotalPaise: 50000, deliveryFeePaise: 0, taxPaise: 0, totalPaise: 50000, currency: "INR",
    });
    expect(() => pricingBreakdown([{ unitPricePaise: -5, quantity: 1 }])).toThrow();
    expect(() => pricingBreakdown([{ unitPricePaise: 100, quantity: 0 }])).toThrow();
  });
  it("high-value threshold is strictly above ?2,000", () => {
    expect(requiresHighValueConfirmation(200000)).toBe(false);
    expect(requiresHighValueConfirmation(200001)).toBe(true);
    expect(requiresHighValueConfirmation(350000)).toBe(true);
  });
  it("request budget can only tighten, never raise the profile budget", () => {
    expect(effectiveBudgetPaise(50000, 1000000)).toBe(50000);
    expect(effectiveBudgetPaise(50000, 20000)).toBe(20000);
    expect(effectiveBudgetPaise(null, 20000)).toBe(20000);
    expect(effectiveBudgetPaise(50000, null)).toBe(50000);
    expect(effectiveBudgetPaise(null, null)).toBeNull();
  });
  it("stricter diet combination is monotonic", () => {
    expect(stricterDiet("veg", "nonveg")).toBe("veg");
    expect(stricterDiet("nonveg", "eggetarian")).toBe("eggetarian");
    expect(stricterDiet("jain", "veg")).toBe("jain");
    expect(stricterDiet(null, "veg")).toBe("veg");
    expect(stricterDiet(undefined, undefined)).toBeNull();
  });
});
