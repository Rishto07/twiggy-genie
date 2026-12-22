import { describe, expect, it } from "vitest";
import {
  classifyPendingReply, extractBudgetMention, extractMaxEtaMinutes, extractRequestAllergens,
  extractRequestDiet, extractSpiceMax, isClearAffirmative, isModificationIntent, mergeRequestConstraints,
  emptyRequestConstraints, normalizeHinglish,
} from "../src/genie/policy.js";

describe("Hinglish constraint parsing", () => {
  it("budget: 'ke andar', 'tak', 'se kam'", () => {
    expect(extractBudgetMention("₹300 ke andar kuch spicy veg order karo")?.rupees).toBe(300);
    expect(extractBudgetMention("500 tak khana")?.rupees).toBe(500);
    expect(extractBudgetMention("400 se kam me dinner")?.rupees).toBe(400);
    expect(extractBudgetMention("₹300 ke andar kuch spicy veg order karo")?.explicitRaise).toBe(false);
  });
  it("allergen: moongfali maps to peanut under negation", () => {
    expect(extractRequestAllergens("Moongfali nahi honi chahiye")).toEqual(["peanut"]);
    expect(extractRequestAllergens("doodh se allergy hai")).toEqual(["dairy"]);
  });
  it("diet: Jain khana", () => {
    expect(extractRequestDiet("Mujhe Jain khana chahiye")).toBe("jain");
    expect(extractRequestDiet("veg khana")).toBe("veg");
  });
  it("ETA and spice in Hinglish", () => {
    expect(extractMaxEtaMinutes("30 minute mein pahunch jaye")).toBe(30);
    expect(extractSpiceMax("kam spicy chahiye")).toBe(2);
  });
  it("quantity modification maps to a modification, never consent", () => {
    expect(normalizeHinglish("Do kar do")).toBe("make it two");
    expect(classifyPendingReply("Do kar do")).toBe("modify");
    expect(classifyPendingReply("Haan, but do kar do")).toBe("modify");
  });
  it("confirmation: explicit Hinglish yes works, mixed yes+modification does not", () => {
    expect(isClearAffirmative("Haan")).toBe(true);
    expect(isClearAffirmative("Haan, order confirm karo")).toBe(true);
    expect(isClearAffirmative("Theek hai")).toBe(true);
    expect(isClearAffirmative("Haan, par paneer hata do")).toBe(false);
    expect(isClearAffirmative("Haan, 2 kar do")).toBe(false);
    expect(isClearAffirmative("paneer hata ke kuch kam spicy add karo")).toBe(false);
    expect(isModificationIntent("paneer hata ke kuch kam spicy add karo")).toBe(true);
  });
  it("merges across turns without weakening", () => {
    let c = emptyRequestConstraints();
    c = mergeRequestConstraints(c, "₹300 ke andar, moongfali nahi");
    c = mergeRequestConstraints(c, "Jain khana chahiye, 30 minute mein");
    c = mergeRequestConstraints(c, "budget 1000 tak");
    expect(c.allergens).toEqual(["peanut"]);
    expect(c.diet).toBe("jain");
    expect(c.maxEtaMinutes).toBe(30);
  });
});
