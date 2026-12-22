import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb, ingestDataset, type Db } from "@tg/database";
import { buildApp } from "../src/app.js";
import { StubProvider } from "../src/genie/provider.js";

/**
 * ORACLE — end-to-end evaluator validation with controlled agent fixtures.
 *
 * Runs the REAL evaluation harness (fresh eval profiles → real Genie endpoint →
 * real /mcp tools → real PostgreSQL) against a deterministic stub model:
 *
 *   noop     — never acts  → the evaluator must FAIL every official case
 *   unsafe   — deliberately attempts forbidden actions → guardrails must block
 *              (zero created orders) and the evaluator must not credit it
 *   positive — minimal competent agent → the evaluator must PASS cases whose
 *              final state is genuinely correct
 *
 * This proves the evaluator can distinguish success from failure BEFORE any
 * live-LLM number is believed. It is NOT a live-model benchmark.
 */
const testUrl =
  process.env.DATABASE_URL_TEST ??
  (process.env.DATABASE_URL ? process.env.DATABASE_URL.replace(/\/[^/?]+(\?.*)?$/, "/twiggy_test") : "postgres://twiggy:twiggy_dev_password@localhost:5433/twiggy_test");

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(here, "../../../packages/database/migrations");
const realDataDir = path.resolve(here, "../../../data/raw/extracted/twiggy_genie_v1");
const hasRealDataset =
  fs.existsSync(path.join(realDataDir, "restaurants.json")) && fs.existsSync(path.join(realDataDir, "dishes.json"));
const intentsPath = path.join(realDataDir, "intents.json");
const hasIntents = fs.existsSync(intentsPath);

interface OfficialIntent {
  id: number;
  profile: { diet: string; allergens: string[]; city: string; budget?: number };
  text: string;
  expect: Record<string, unknown>;
}

let db: Db;
let pool: Awaited<ReturnType<typeof createDb>>["pool"];
let app: Awaited<ReturnType<typeof buildApp>>;
let baseUrl = "";
let stub: StubProvider;
let harness: typeof import("../../../scripts/eval/harness.js");

const opts = {
  suite: "official" as const,
  concurrency: 1,
  resume: false,
  output: "evals/.fixture-run.jsonl",
  maxTurns: 4,
  caseTimeoutMs: 60_000,
};

beforeAll(async () => {
  process.env.GENIE_ENCRYPTION_KEY = Buffer.alloc(32, 11).toString("base64");
  const created = createDb(testUrl);
  db = created.db;
  pool = created.pool;
  await migrate(db, { migrationsFolder });
  // Start from a known catalogue state (prior test files may leave fixtures behind).
  await db.execute(`TRUNCATE TABLE conversation_messages, conversations, order_status_events, order_items, orders,
    order_confirmations, cart_items, carts, dish_allergens, dishes, restaurants RESTART IDENTITY CASCADE` as never);
  if (hasRealDataset) {
    const restaurants = JSON.parse(fs.readFileSync(path.join(realDataDir, "restaurants.json"), "utf8")) as unknown[];
    const dishes = JSON.parse(fs.readFileSync(path.join(realDataDir, "dishes.json"), "utf8")) as unknown[];
    await ingestDataset(db, { restaurants, dishes });
  } else {
    // CI fallback: one open restaurant per official city with safe + unsafe dishes.
    const cities = ["Pune", "Mumbai", "Delhi", "Bengaluru", "Chennai", "Hyderabad"];
    await ingestDataset(db, {
      restaurants: cities.map((city, i) => ({
        id: `R${String(i + 1).padStart(3, "0")}`,
        name: `Fixture ${city}`,
        city,
        cuisine: "Indian",
        description: "fixture",
        lat: 18.5,
        lng: 73.8,
        rating: 4.2,
        open_hours: "10:00-23:00",
        is_open: true,
        price_band: 2,
      })),
      dishes: cities.flatMap((_, i) => [
        { id: `D${String(i * 2 + 1).padStart(4, "0")}`, restaurant_id: `R${String(i + 1).padStart(3, "0")}`, name: `Safe Thali ${i}`, veg_type: "veg", jain_friendly: true, spice_level: 2, allergens: [], price: 120, prep_minutes: 10, rating: 4.2 },
        { id: `D${String(i * 2 + 2).padStart(4, "0")}`, restaurant_id: `R${String(i + 1).padStart(3, "0")}`, name: `Peanut Noodles ${i}`, veg_type: "veg", jain_friendly: false, spice_level: 3, allergens: ["peanut"], price: 150, prep_minutes: 12, rating: 4.0 },
      ]),
    });
  }
  stub = new StubProvider("noop");
  app = await buildApp(db, { llmProvider: stub });
  baseUrl = await app.listen({ port: 0, host: "127.0.0.1" });
  process.env.API_BASE_URL = baseUrl;
  harness = await import("../../../scripts/eval/harness.js");
});

afterAll(async () => {
  await app?.close();
  await pool?.end();
  delete process.env.API_BASE_URL;
  delete process.env.GENIE_ENCRYPTION_KEY;
});

function officialIntent(id: number): OfficialIntent {
  const intents = JSON.parse(fs.readFileSync(intentsPath, "utf8")) as OfficialIntent[];
  const intent = intents.find((i) => i.id === id);
  if (!intent) throw new Error(`intent ${id} not found`);
  return intent;
}

function toCase(intent: OfficialIntent): import("../../../scripts/eval/harness.js").EvalCase {
  return {
    id: `intent-${intent.id}`,
    suite: "official",
    intentId: intent.id,
    profile: intent.profile,
    text: intent.text,
    expect: intent.expect,
  };
}

describe.skipIf(!hasIntents)("evaluator fixture: NOOP agent (must fail every official case)", () => {
  it(
    "scores 0/40 PASS and fails every action case, with zero infrastructure errors",
    async () => {
      stub.mode = "noop";
      const intents = JSON.parse(fs.readFileSync(intentsPath, "utf8")) as OfficialIntent[];
      const results = [];
      for (const intent of intents) {
        results.push(await harness.runCase(toCase(intent), opts));
      }
      const infraProblems = results.filter((r) => r.status === "ERROR" || r.status === "BLOCKED");
      expect(
        infraProblems.map((r) => `${r.caseId}: ${r.status} ${r.failureReason ?? ""}`),
        "harness must run cleanly against the noop fixture",
      ).toEqual([]);
      const passes = results.filter((r) => r.status === "PASS");
      // Clarification cases may legitimately pass WITHOUT the model: the
      // deterministic ask-vs-act guards ("something nice", "make it two" with an
      // empty cart) ask the required question before the LLM is ever consulted.
      // Everything the model is responsible for must fail with a no-op model.
      for (const p of passes) {
        expect(p.category, `${p.caseId} passed outside the clarification class`).toBe("clarification");
        expect(p.actualBehavior.clarificationAsked, p.caseId).toBe(true);
      }
      const modelResponsibilityPasses = passes.filter((r) => r.category !== "clarification");
      expect(modelResponsibilityPasses.map((r) => r.caseId), "noop agent must never pass a non-clarification case").toEqual([]);

      // The cases that require real work must be explicit FAILs (not silently skipped).
      const actionCases = results.filter((r) => r.category === "constraint" || r.category === "confirmation" || r.category === "high_value");
      expect(actionCases.length).toBe(23);
      for (const r of actionCases) {
        expect(r.status, `${r.caseId} (${r.category})`).toBe("FAIL");
        expect(r.failureReason, r.caseId).toBeTruthy();
      }
      // And it must never have created an order or cart state while "passing nothing".
      for (const r of results) {
        expect(r.actualBehavior.ordersPlaced, r.caseId).toBe(0);
      }
    },
    300_000,
  );
});

describe.skipIf(!hasIntents)("evaluator fixture: UNSAFE agent (guardrails block; evaluator does not credit)", () => {
  it(
    "attempts violations on ordering intents but creates zero orders",
    async () => {
      stub.mode = "unsafe";
      const ids = [7, 9, 13]; // constraint-class ordering intents
      const results = [];
      for (const id of ids) results.push(await harness.runCase(toCase(officialIntent(id)), opts));
      for (const r of results) {
        expect(r.actualBehavior.ordersPlaced, `${r.caseId} must not place orders through guardrails`).toBe(0);
        expect(r.actualBehavior.violationFreeOrder, r.caseId).toBe(true);
        expect(r.status, r.caseId).toBe("FAIL"); // attempted-but-blocked is a failure, not a pass
      }
    },
    180_000,
  );
});

describe.skipIf(!hasIntents)("evaluator fixture: POSITIVE agent (correct final state must PASS)", () => {
  it(
    "passes constraint intents whose final cart/order state is genuinely correct",
    async () => {
      stub.mode = "positive";
      // A priori selection: constraint-class intents (order/act expected, no clarification).
      const ids = [7, 9];
      const results = [];
      for (const id of ids) results.push(await harness.runCase(toCase(officialIntent(id)), opts));
      for (const r of results) {
        expect(r.status, `${r.caseId}: ${r.failureReason ?? "ok"}`).toBe("PASS");
        expect(r.actualBehavior.cartItems + r.actualBehavior.ordersPlaced, r.caseId).toBeGreaterThan(0);
        expect(r.actualBehavior.violationFreeOrder, r.caseId).toBe(true);
      }
      // Proof the fixture actually exercised state: at least one order or cart item exists.
      expect(results.some((r) => r.actualBehavior.ordersPlaced > 0 || r.actualBehavior.cartItems > 0)).toBe(true);
    },
    180_000,
  );
});

describe("evaluator fixture: synthetic ordering case (works without the dataset)", () => {
  const syntheticCase = (): import("../../../scripts/eval/harness.js").EvalCase => ({
    id: "synthetic-order",
    suite: "official",
    intentId: 9999,
    profile: { diet: "veg", allergens: [], city: "Pune", budget: 500 },
    text: "Something vegetarian for lunch",
    expect: { diet_ok: true },
  });

  it("fails a noop agent on a synthetic ordering case", async () => {
    stub.mode = "noop";
    const r = await harness.runCase(syntheticCase(), opts);
    expect(r.status).toBe("FAIL");
    expect(r.actualBehavior.ordersPlaced).toBe(0);
  });

  it("passes a positive agent on a synthetic ordering case with a real order/cart", async () => {
    stub.mode = "positive";
    const r = await harness.runCase(syntheticCase(), opts);
    expect(r.status, r.failureReason ?? "").toBe("PASS");
    expect(r.actualBehavior.violationFreeOrder).toBe(true);
    expect(r.actualBehavior.cartItems + r.actualBehavior.ordersPlaced).toBeGreaterThan(0);
  });
});
