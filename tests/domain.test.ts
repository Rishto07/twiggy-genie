import { describe, expect, it } from "vitest";
import {
  allergenConflict, canAccessOwnedResource, cartTotalPaise, isAllergenSafe, isDietCompatible,
  isDishSuitable, isRestaurantAvailable, isValidQuantity, isWithinBudget, normalizeAllergen,
  normalizeAllergens, paiseToRupees, rupeesToPaise, type DishSafetyFacts,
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
