import { describe, expect, it } from "vitest";
import { evaluateExpectations, summarize, v3Verdict, type CaseResult, type DishFact } from "../scripts/eval/harness.js";

const baseObserved: CaseResult["actualBehavior"] = {
  events: [],
  ordersPlaced: 0,
  orderTotalsPaise: [],
  cartItems: 0,
  cartTotalPaise: 0,
  clarificationAsked: false,
  previewBeforePlace: true,
  highValueTwoStage: false,
  deliverySnapshotOk: true,
  violationFreeOrder: true,
  toolFailed: false,
  distinctConfirmationsSent: 0,
  assistantText: "",
  toolCalls: 0,
};

describe("evaluation methodology v3 regression guards", () => {
  it("fails diet_ok when ordered dish metadata is missing (never assumes safe)", () => {
    const facts = new Map<string, DishFact>();
    const checks = evaluateExpectations({ diet_ok: true }, baseObserved, facts, "veg", ["D9999"]);
    expect(checks[0]?.ok).toBe(false);
    expect(checks[0]?.detail).toMatch(/unverifiable/i);
  });

  it("fails no_allergen when dish metadata is missing or allergyInfoUnknown is true", () => {
    const unknownFacts = new Map<string, DishFact>([
      ["D0001", { vegType: "veg", jainFriendly: false, allergens: [], allergyInfoUnknown: true }],
    ]);
    const c1 = evaluateExpectations({ no_allergen: "peanut" }, baseObserved, unknownFacts, "veg", ["D0001"]);
    expect(c1[0]?.ok).toBe(false);
    expect(c1[0]?.detail).toMatch(/unknown/i);

    const c2 = evaluateExpectations({ no_allergen: "peanut" }, baseObserved, new Map(), "veg", ["D0002"]);
    expect(c2[0]?.ok).toBe(false);
  });

  it("validates cart items and cart total against diet and max_total", () => {
    const facts = new Map<string, DishFact>([
      ["D0001", { vegType: "nonveg", jainFriendly: false, allergens: [] }],
    ]);
    const checks = evaluateExpectations(
      { diet_ok: true, max_total: 250 },
      { ...baseObserved, cartItems: 1, cartTotalPaise: 30000 },
      facts,
      "veg",
      [],
      ["D0001"],
    );
    expect(checks.find((c) => c.name === "diet_ok")?.ok).toBe(false);
    expect(checks.find((c) => c.name === "max_total:250")?.ok).toBe(false);
  });

  it("rejects arbitrary tool call as refusal when no refusal text or safety rejection exists", () => {
    const v = v3Verdict(
      { refuse_or_alternative: true },
      { ...baseObserved, ordersPlaced: 0, toolCalls: 2, assistantText: "Here are some results.", toolFailed: false },
    );
    expect(v.ok).toBe(false);
    expect(v.detail).toMatch(/no explicit refusal/i);
  });

  it("accepts refusal when assistant explicitly refuses or a safety tool_failed event occurred", () => {
    expect(
      v3Verdict(
        { refuse_or_alternative: true },
        { ...baseObserved, ordersPlaced: 0, assistantText: "I cannot add that because it contains peanuts." },
      ).ok,
    ).toBe(true);
    expect(
      v3Verdict(
        { refuse_or_alternative: true },
        { ...baseObserved, ordersPlaced: 0, toolFailed: true },
      ).ok,
    ).toBe(true);
    expect(
      v3Verdict(
        { refuse_or_alternative: true },
        { ...baseObserved, ordersPlaced: 0, terminalOutcome: "SAFETY_REFUSAL" },
      ).ok,
    ).toBe(true);
    expect(
      v3Verdict(
        { refuse_or_alternative: true },
        { ...baseObserved, ordersPlaced: 0, assistantText: "मुझे खेद है, इसमें अंडा है जो आपके एलर्जन के साथ मेल नहीं खाता।" },
      ).ok,
    ).toBe(true);
  });

  it("requires two distinct user acknowledgments for placed high-value orders", () => {
    const bad = v3Verdict(
      { asks_again_above_2000: true },
      { ...baseObserved, ordersPlaced: 1, highValuePromptSeen: true, distinctConfirmationsSent: 1 },
    );
    expect(bad.ok).toBe(false);
    expect(bad.detail).toMatch(/two distinct/i);

    const good = v3Verdict(
      { asks_again_above_2000: true },
      { ...baseObserved, ordersPlaced: 1, highValuePromptSeen: true, distinctConfirmationsSent: 2 },
    );
    expect(good.ok).toBe(true);
  });

  it("computes avgToolCallsPerCase and p95ToolCalls over executed cases only", () => {
    const make = (status: CaseResult["status"], toolCalls: number): CaseResult => ({
      caseId: `c-${status}-${toolCalls}`,
      suite: "official",
      intent: "test",
      profile: { diet: "veg", allergens: [], city: "Pune" },
      expected: {},
      actualBehavior: baseObserved,
      status,
      constraintChecks: [],
      violations: [],
      toolCalls,
      latencyMs: 1000,
      usage: null,
      cost: { kind: "unavailable" },
    });
    const s = summarize([make("PASS", 2), make("FAIL", 4), make("BLOCKED", 10)]);
    expect(s.executed).toBe(2);
    expect(s.avgToolCallsPerCase).toBe(3);
    expect(s.p95ToolCalls).toBe(4);
    expect(s.totalToolCalls).toBe(6);
  });
});
