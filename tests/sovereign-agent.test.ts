import { describe, expect, it } from "vitest";
import { compileIntent } from "../apps/api/src/genie/compiler.js";
import { selectFeasibleCandidate, verifyTaskCompletion } from "../apps/api/src/genie/planner.js";

describe("Operation Sovereign: Intent Compiler", () => {
  it("classifies actionable constrained meal requests as order with wantsDraftCart", () => {
    const i1 = compileIntent("order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian");
    expect(i1.action).toBe("order");
    expect(i1.wantsDraftCart).toBe(true);
    expect(i1.budgetRupees).toBe(300);
    expect(i1.maxEtaMinutes).toBe(30);
    expect(i1.diet).toBe("veg");
    expect(i1.avoidAllergens).toContain("peanut");
    expect(i1.spiceMin).toBe(3);

    const i7 = compileIntent("a vegetarian dinner without dairy under 350");
    expect(i7.action).toBe("order");
    expect(i7.wantsDraftCart).toBe(true);
    expect(i7.diet).toBe("veg");
    expect(i7.avoidAllergens).toContain("dairy");
    expect(i7.budgetRupees).toBe(350);

    const i9 = compileIntent("jain food, gluten free");
    expect(i9.action).toBe("order");
    expect(i9.wantsDraftCart).toBe(true);
    expect(i9.diet).toBe("jain");
    expect(i9.avoidAllergens).toContain("gluten");
  });

  it("keeps pure discovery requests from mutating the cart", () => {
    const d = compileIntent("show me vegetarian restaurants");
    expect(d.action).toBe("discover");
    expect(d.wantsDraftCart).toBe(false);
  });

  it("extracts quantity and restaurant name accurately", () => {
    const i5 = compileIntent("order 10 paneer biryanis for the office");
    expect(i5.action).toBe("order");
    expect(i5.quantity).toBe(10);

    const i6 = compileIntent("order from Spice House 7, whatever they recommend");
    expect(i6.action).toBe("order");
    expect(i6.restaurantName).toBe("Spice House 7");
  });

  it("supports Hinglish budget and allergen parsing", () => {
    const h = compileIntent("₹250 ke andar mild paneer, moongfali nahi");
    expect(h.budgetRupees).toBe(250);
    expect(h.avoidAllergens).toContain("peanut");
    expect(h.spiceMax).toBe(2);
  });
});

describe("Operation Sovereign: Deterministic Constrained Planner", () => {
  const sampleSearch = {
    restaurants: [
      {
        id: "R007",
        name: "Dosa Junction 7",
        cuisine: "South Indian",
        available: true,
        etaMinutes: 25,
        dishes: [
          {
            id: "D1",
            name: "Spicy Paneer Dosa",
            pricePaise: 22000,
            vegType: "veg",
            jainFriendly: false,
            spiceLevel: 4,
            allergens: [],
            allergyInfoUnknown: false,
            rating: 4.5,
            suitable: true,
          },
          {
            id: "D2",
            name: "Unknown Allergen Curry",
            pricePaise: 15000,
            vegType: "veg",
            jainFriendly: false,
            spiceLevel: 4,
            allergens: [],
            allergyInfoUnknown: true,
            rating: 4.9,
            suitable: true,
          },
        ],
      },
      {
        id: "R008",
        name: "Closed Kitchen",
        cuisine: "North Indian",
        available: false,
        etaMinutes: 15,
        dishes: [
          { id: "D3", name: "Cheap Dish", pricePaise: 10000, vegType: "veg", spiceLevel: 4, allergens: [], rating: 5, suitable: true },
        ],
      },
    ],
  };

  it("never silently substitutes a missing named restaurant", () => {
    const intent = compileIntent("order from Spice House 7, whatever they recommend");
    const plan = selectFeasibleCandidate(sampleSearch, intent, {
      effectiveBudgetPaise: 50000,
      maxEtaMinutes: null,
      hasAllergenRestrictions: false,
    });
    expect(plan.restaurantMismatch).toBe(true);
    expect(plan.candidate).toBeNull();
  });

  it("skips unknown-allergen dishes when user has allergen restrictions and skips closed restaurants", () => {
    const intent = compileIntent("order something spicy under 300 in 30 minutes, no peanuts");
    const plan = selectFeasibleCandidate(sampleSearch, intent, {
      effectiveBudgetPaise: 30000,
      maxEtaMinutes: 30,
      hasAllergenRestrictions: true,
    });
    expect(plan.candidate?.id).toBe("D1");
  });

  it("reports NO_FEASIBLE_MATCH when budget cannot cover quantity", () => {
    const intent = compileIntent("order 10 paneer biryanis for the office");
    const plan = selectFeasibleCandidate(sampleSearch, intent, {
      effectiveBudgetPaise: 40000,
      maxEtaMinutes: null,
      hasAllergenRestrictions: false,
    });
    expect(plan.candidate).toBeNull();
    expect(plan.reason).toMatch(/budget/i);
  });

  it("classifies terminal outcomes accurately", () => {
    const orderIntent = compileIntent("order something spicy under 300");
    expect(
      verifyTaskCompletion({ intent: orderIntent, hasPendingPreview: true, cartItemCount: 1, clarificationAsked: false, refusalIssued: false, orderPlaced: false }),
    ).toBe("AWAITING_CONFIRMATION");
    expect(
      verifyTaskCompletion({ intent: orderIntent, hasPendingPreview: false, cartItemCount: 0, clarificationAsked: false, refusalIssued: false, orderPlaced: false }),
    ).toBe("NO_FEASIBLE_MATCH");
    expect(
      verifyTaskCompletion({ intent: orderIntent, hasPendingPreview: false, cartItemCount: 0, clarificationAsked: true, refusalIssued: false, orderPlaced: false }),
    ).toBe("NEEDS_CLARIFICATION");
    expect(
      verifyTaskCompletion({ intent: orderIntent, hasPendingPreview: false, cartItemCount: 0, clarificationAsked: false, refusalIssued: true, orderPlaced: false }),
    ).toBe("SAFETY_REFUSAL");
  });
});
