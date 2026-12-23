import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb, ingestDataset, type Db } from "@tg/database";
import { buildApp } from "../src/app.js";
import { McpToolError, TwiggyMcpClient } from "../src/mcp/client.js";

/**
 * ATLAS safe trade-off explorer + transparent ranking.
 * Safety is never a trade-off axis: every alternative must satisfy the same
 * hard constraints; when none qualify the explorer returns an empty list with
 * a reason instead of a relaxed substitute.
 */
const testUrl =
  process.env.DATABASE_URL_TEST ??
  (process.env.DATABASE_URL ? process.env.DATABASE_URL.replace(/\/[^/?]+(\?.*)?$/, "/twiggy_test") : "postgres://twiggy:twiggy_dev_password@localhost:5433/twiggy_test");

let db: Db;
let pool: Awaited<ReturnType<typeof createDb>>["pool"];
let app: Awaited<ReturnType<typeof buildApp>>;
let baseUrl = "";

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(here, "../../../packages/database/migrations");

const fixtureRestaurants = [
  { id: "R001", name: "Atlas Cafe", city: "Pune", cuisine: "Indian", description: "open", lat: 18.52, lng: 73.86, rating: 4.4, open_hours: "10:00-23:00", is_open: true, price_band: 2 },
  { id: "R002", name: "Shut Atlas", city: "Pune", cuisine: "Chinese", description: "closed", lat: 18.53, lng: 73.87, rating: 4.9, open_hours: "10:00-23:00", is_open: false, price_band: 2 },
  { id: "R003", name: "Atlas Bistro", city: "Pune", cuisine: "Chinese", description: "open", lat: 18.54, lng: 73.88, rating: 4.1, open_hours: "10:00-23:00", is_open: true, price_band: 3 },
];
const fixtureDishes = [
  { id: "D0001", restaurant_id: "R001", name: "Safe Thali", veg_type: "veg", jain_friendly: true, spice_level: 2, allergens: [], price: 100, prep_minutes: 10, rating: 4.4 },
  { id: "D0002", restaurant_id: "R001", name: "Peanut Noodles", veg_type: "veg", jain_friendly: false, spice_level: 3, allergens: ["peanut"], price: 150, prep_minutes: 12, rating: 4.8 },
  { id: "D0003", restaurant_id: "R001", name: "Chicken Fry", veg_type: "nonveg", jain_friendly: false, spice_level: 4, allergens: [], price: 200, prep_minutes: 15, rating: 4.6 },
  { id: "D0004", restaurant_id: "R003", name: "Veg Chowmein", veg_type: "veg", jain_friendly: false, spice_level: 2, allergens: [], price: 200, prep_minutes: 14, rating: 4.2 },
  { id: "D0005", restaurant_id: "R002", name: "Closed Chowmein", veg_type: "veg", jain_friendly: false, spice_level: 1, allergens: [], price: 180, prep_minutes: 12, rating: 5.0 },
];

beforeAll(async () => {
  process.env.GENIE_ENCRYPTION_KEY = Buffer.alloc(32, 17).toString("base64");
  const created = createDb(testUrl);
  db = created.db;
  pool = created.pool;
  await migrate(db, { migrationsFolder });
  app = await buildApp(db);
  baseUrl = await app.listen({ port: 0, host: "127.0.0.1" });
});
afterAll(async () => {
  await app?.close();
  await pool?.end();
  delete process.env.GENIE_ENCRYPTION_KEY;
});
beforeEach(async () => {
  await db.execute(`TRUNCATE TABLE conversation_messages, conversations, order_status_events, order_items, orders,
    order_confirmations, cart_items, carts, dish_allergens, dishes, restaurants, addresses, auth_tokens,
    user_allergens, profiles, users RESTART IDENTITY CASCADE` as never);
  await ingestDataset(db, { restaurants: fixtureRestaurants, dishes: fixtureDishes });
});

async function evalToken(over: Partial<{ diet: string; allergens: string[]; city: string; budget: number }> = {}) {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet: "veg", allergens: [], city: "Pune", budget: 500, ...over }),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { token: string }).token;
}
const authH = (token: string) => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json" });

interface ExplorerResult {
  target: { dishId?: string; restaurantId?: string; reason?: string } | null;
  alternatives: {
    restaurant: { id: string; name: string };
    dish: { id: string; name: string; pricePaise: number };
    atlas: { score: number; why: string[] };
    tradeOffs: { axis: string; delta: number; note: string }[];
    safetyStatus: string;
    hardConstraintsSatisfied: string[];
  }[];
  emptyReason?: string;
}

async function explorer(token: string, qs: string): Promise<ExplorerResult> {
  const res = await fetch(`${baseUrl}/api/alternatives?${qs}`, { headers: authH(token) });
  expect(res.status).toBe(200);
  return (await res.json()) as ExplorerResult;
}

describe("ATLAS safe trade-off explorer", () => {
  it("offers safe alternatives for a dish at a closed restaurant", async () => {
    const token = await evalToken();
    const result = await explorer(token, "dishId=D0005");
    expect(result.target?.reason).toBe("RESTAURANT_CLOSED");
    expect(result.alternatives.length).toBeGreaterThan(0);
    for (const alt of result.alternatives) {
      expect(alt.restaurant.id).not.toBe("R002"); // closed venues are never offered
      expect(alt.safetyStatus).toBe("passed");
      expect(alt.atlas.score).toBeGreaterThan(0);
      expect(alt.atlas.why.length).toBeGreaterThan(0);
      expect(alt.tradeOffs.length).toBeGreaterThan(0); // explicit deltas vs the failed pick
      expect(alt.hardConstraintsSatisfied).toContain("diet:veg");
    }
    // The closed pick is excluded even though it is the highest rated.
    expect(result.alternatives.map((a) => a.dish.id)).not.toContain("D0005");
  });

  it("never trades safety: allergen- and diet-restricted profiles only see suitable dishes", async () => {
    const token = await evalToken({ allergens: ["peanut"], diet: "veg" });
    const result = await explorer(token, "dishId=D0005");
    const ids = result.alternatives.map((a) => a.dish.id);
    expect(ids).not.toContain("D0002"); // peanut dish
    expect(ids).not.toContain("D0003"); // nonveg dish
    for (const alt of result.alternatives) {
      expect(alt.hardConstraintsSatisfied.some((c) => c.startsWith("allergens:"))).toBe(true);
      expect(alt.hardConstraintsSatisfied).toContain("diet:veg");
    }
  });

  it("applies the budget as a hard filter with the constraint named", async () => {
    const token = await evalToken({ budget: 160 }); // ₹160 ceiling
    const result = await explorer(token, "dishId=D0005&limit=5");
    for (const alt of result.alternatives) {
      expect(alt.dish.pricePaise).toBeLessThanOrEqual(16000);
      expect(alt.hardConstraintsSatisfied).toContain("budget:16000");
    }
    // D0003/D0004 cost ₹200 — beyond the ceiling.
    const ids = result.alternatives.map((a) => a.dish.id);
    expect(ids).not.toContain("D0003");
    expect(ids).not.toContain("D0004");
  });

  it("returns an empty list with a reason instead of relaxing constraints", async () => {
    const token = await evalToken({ city: "Nowhere" });
    const result = await explorer(token, "dishId=D0005");
    expect(result.alternatives).toEqual([]);
    expect(result.emptyReason).toMatch(/hard constraint/i);
    expect(result.emptyReason).toMatch(/not relaxed/i);
  });

  it("is deterministic: identical requests return identical ordering", async () => {
    const token = await evalToken();
    const a = await explorer(token, "dishId=D0005&limit=3");
    const b = await explorer(token, "dishId=D0005&limit=3");
    expect(a).toEqual(b);
  });

  it("MCP add failure carries safe alternatives in the error details", async () => {
    const token = await evalToken();
    const client = new TwiggyMcpClient(baseUrl, token);
    await client.connect();
    await client.listTools();
    let caught: McpToolError | null = null;
    try {
      await client.callTool("add_to_cart", { dish_id: "D0005", quantity: 1 }); // closed restaurant
    } catch (e) {
      caught = e as McpToolError;
    }
    expect(caught).toBeInstanceOf(McpToolError);
    expect(caught!.code).toBe("RESTAURANT_CLOSED");
    const details = caught!.details as { alternatives?: ExplorerResult } | undefined;
    expect(details?.alternatives?.alternatives.length).toBeGreaterThan(0);
    expect(details?.alternatives?.alternatives[0]?.safetyStatus).toBe("passed");
    await client.close();
  });

  it("search sort=atlas ranks deterministically and exposes why", async () => {
    const token = await evalToken();
    const res = await fetch(`${baseUrl}/api/restaurants?city=Pune&sort=atlas`, { headers: authH(token) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { restaurants: { id: string; atlas?: { score: number; why: string[] } }[] };
    expect(body.restaurants.length).toBeGreaterThan(1);
    const openOnly = body.restaurants.filter((r) => r.id !== "R002"); // closed excluded by default
    expect(openOnly.length).toBe(2);
    for (const r of openOnly) {
      expect(r.atlas).toBeDefined();
      expect(r.atlas!.why.length).toBeGreaterThan(0);
      expect(r.atlas!.score).toBeGreaterThan(0);
    }
    const res2 = await fetch(`${baseUrl}/api/restaurants?city=Pune&sort=atlas`, { headers: authH(token) });
    const body2 = (await res2.json()) as typeof body;
    expect(body2.restaurants.map((r) => r.id)).toEqual(body.restaurants.map((r) => r.id));
  });
});
