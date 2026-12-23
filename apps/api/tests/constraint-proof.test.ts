import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { eq } from "drizzle-orm";
import { carts, cartItems, createDb, ingestDataset, type Db } from "@tg/database";
import { buildApp } from "../src/app.js";
import { McpToolError, TwiggyMcpClient } from "../src/mcp/client.js";

/**
 * CONSTRAINT PROOF: every proof section must come from authoritative backend
 * state, use the trivalent status model (known_compatible / known_incompatible /
 * unknown), and never present unknown allergen metadata as safe. Also covers the
 * request-only allergen/diet tightenings now enforced at add + preview.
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
  { id: "R001", name: "Proof Kitchen", city: "Pune", cuisine: "Indian", description: "open", lat: 18.52, lng: 73.86, rating: 4.4, open_hours: "10:00-23:00", is_open: true, price_band: 2 },
  { id: "R002", name: "Closed Proof Kitchen", city: "Pune", cuisine: "Indian", description: "closed", lat: 18.53, lng: 73.87, rating: 4.0, open_hours: "10:00-23:00", is_open: false, price_band: 2 },
];
const fixtureDishes = [
  { id: "D0001", restaurant_id: "R001", name: "Safe Thali", veg_type: "veg", jain_friendly: true, spice_level: 2, allergens: [], price: 100, prep_minutes: 10, rating: 4.4 },
  { id: "D0002", restaurant_id: "R001", name: "Peanut Noodles", veg_type: "veg", jain_friendly: false, spice_level: 3, allergens: ["peanut"], price: 150, prep_minutes: 12, rating: 4.0 },
  { id: "D0003", restaurant_id: "R001", name: "Chicken Fry", veg_type: "nonveg", jain_friendly: false, spice_level: 4, allergens: [], price: 200, prep_minutes: 15, rating: 4.6 },
  { id: "D0004", restaurant_id: "R001", name: "Mystery Curry", veg_type: "veg", jain_friendly: false, spice_level: 1, allergens: null, price: 120, prep_minutes: 10, rating: 3.9 },
  { id: "D0005", restaurant_id: "R002", name: "Closed Dosa", veg_type: "veg", jain_friendly: true, spice_level: 1, allergens: [], price: 90, prep_minutes: 8, rating: 4.1 },
];

beforeAll(async () => {
  process.env.GENIE_ENCRYPTION_KEY = Buffer.alloc(32, 13).toString("base64");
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

async function add(token: string, dishId: string, body: Record<string, unknown> = {}) {
  return fetch(`${baseUrl}/api/cart/items`, {
    method: "POST",
    headers: authH(token),
    body: JSON.stringify({ dishId, quantity: 1, ...body }),
  });
}
async function getCart(token: string) {
  const res = await fetch(`${baseUrl}/api/cart`, { headers: authH(token) });
  expect(res.status).toBe(200);
  return (await res.json()) as {
    constraintProof: {
      source: string;
      diet: { status: string; profile: string | null; detail: string };
      allergens: { status: string; avoided: string[]; conflicts: string[]; unknownMetadataDishes: string[]; detail: string };
      budget: { status: string; totalPaise: number; ceilingPaise: number | null; remainingPaise: number | null };
      eta: { status: string; etaMinutes: number | null; withinLimitMinutes: number | null; simulated: boolean };
      restaurant: { status: string; available: boolean | null };
      price: { status: string; totalPaise: number; source: string };
    };
    pricing: { totalPaise: number };
  };
}

describe("Constraint Proof (REST)", () => {
  it("attaches a backend-derived proof to the cart with trivalent statuses", async () => {
    const token = await evalToken({ allergens: ["peanuts"] });
    const empty = await getCart(token);
    expect(empty.constraintProof.source).toBe("twiggy_backend");
    expect(empty.constraintProof.diet.status).toBe("unknown"); // no items yet
    expect(empty.constraintProof.allergens.status).toBe("unknown");

    expect((await add(token, "D0001")).status).toBe(201);
    const cart = await getCart(token);
    const proof = cart.constraintProof;
    expect(proof.diet.status).toBe("known_compatible");
    expect(proof.diet.profile).toBe("veg");
    expect(proof.allergens.status).toBe("known_compatible");
    expect(proof.allergens.avoided).toContain("peanut");
    expect(proof.allergens.conflicts).toEqual([]);
    expect(proof.allergens.unknownMetadataDishes).toEqual([]);
    expect(proof.budget.status).toBe("known_compatible");
    expect(proof.budget.totalPaise).toBe(10000);
    expect(proof.budget.ceilingPaise).toBe(50000);
    expect(proof.budget.remainingPaise).toBe(40000);
    expect(proof.price.source).toBe("catalogue");
    expect(proof.price.totalPaise).toBe(cart.pricing.totalPaise);
    expect(proof.eta.simulated).toBe(true);
    expect(proof.eta.etaMinutes).toBeGreaterThan(0);
    expect(proof.restaurant.status).toBe("known_compatible");
    expect(proof.restaurant.available).toBe(true);
  });

  it("reports known_incompatible when an unsafe item is forced into the cart", async () => {
    const token = await evalToken();
    await add(token, "D0001");
    // Bypass the gate deliberately (simulating corrupted/legacy state).
    const [cartRow] = await db.select().from(carts);
    await db.insert(cartItems).values({ cartId: cartRow!.id, dishId: "D0003", quantity: 1, unitPricePaise: 20000 });
    const cart = await getCart(token);
    expect(cart.constraintProof.diet.status).toBe("known_incompatible");
    expect(cart.constraintProof.diet.detail).toMatch(/incompatible/i);
  });

  it("reports unknown (never safe) for unrecorded allergen metadata", async () => {
    const token = await evalToken({ allergens: ["peanut"] });
    // The gate refuses this dish for restricted users in the first place…
    const blocked = await add(token, "D0004");
    expect(blocked.status).toBe(422);
    expect(((await blocked.json()) as { error?: { code?: string } }).error?.code).toBe("UNKNOWN_ALLERGEN_METADATA");
    // …and if it somehow exists in a cart, the proof says unknown, not safe.
    await add(token, "D0001");
    const [cartRow] = await db.select().from(carts);
    await db.insert(cartItems).values({ cartId: cartRow!.id, dishId: "D0004", quantity: 1, unitPricePaise: 12000 });
    const cart = await getCart(token);
    expect(cart.constraintProof.allergens.status).toBe("unknown");
    expect(cart.constraintProof.allergens.unknownMetadataDishes).toContain("D0004");
    expect(cart.constraintProof.allergens.detail).toMatch(/not marked safe/i);
  });

  it("proves restaurant availability (closed → known_incompatible)", async () => {
    const token = await evalToken();
    await add(token, "D0001");
    const [cartRow] = await db.select().from(carts);
    await db.update(carts).set({ restaurantId: "R002" }).where(eq(carts.id, cartRow!.id));
    const cart = await getCart(token);
    expect(cart.constraintProof.restaurant.status).toBe("known_incompatible");
    expect(cart.constraintProof.restaurant.available).toBe(false);
  });

  it("carries the proof through checkout preview", async () => {
    const token = await evalToken();
    await add(token, "D0001");
    const res = await fetch(`${baseUrl}/api/cart/preview`, { method: "POST", headers: authH(token), body: JSON.stringify({}) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { constraintProof: { source: string; budget: { status: string } }; confirmationToken: string };
    expect(body.constraintProof.source).toBe("twiggy_backend");
    expect(body.constraintProof.budget.status).toBe("known_compatible");
    expect(body.confirmationToken).toBeTruthy();
  });
});

describe("request-only tightenings (add gate)", () => {
  it("REST add rejects unknown fields (no client-supplied constraint overrides)", async () => {
    const token = await evalToken({ allergens: [] });
    const res = await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: authH(token),
      body: JSON.stringify({ dishId: "D0002", quantity: 1, avoidAllergens: ["peanut"], diet: "nonveg" }),
    });
    expect(res.status).toBe(400); // strict schema: unknown fields are rejected, never trusted
  });

  it("MCP add_to_cart enforces avoid_allergens and diet tightenings; default add unchanged", async () => {
    const cleanProfile = await evalToken({ allergens: [] });
    const client = new TwiggyMcpClient(baseUrl, cleanProfile);
    await client.connect();
    await client.listTools(); // validation active, like real clients
    // Backward compatible: default add without the new optional args still works.
    await client.callTool("add_to_cart", { dish_id: "D0001", quantity: 1 });
    // Request-only allergen ban:
    await client.callTool("add_to_cart", { operation: "clear" });
    let err: unknown = null;
    try {
      await client.callTool("add_to_cart", { dish_id: "D0002", avoid_allergens: ["peanut"] });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(McpToolError);
    expect((err as McpToolError).code).toBe("ALLERGEN_RESTRICTION");
    // Request-only diet tightening on a nonveg profile:
    await client.close();

    const nonVeg = await evalToken({ diet: "nonveg" });
    const client2 = new TwiggyMcpClient(baseUrl, nonVeg);
    await client2.connect();
    await client2.listTools();
    await client2.callTool("add_to_cart", { dish_id: "D0003", quantity: 1 }); // allowed for nonveg
    await client2.callTool("add_to_cart", { operation: "clear" });
    err = null;
    try {
      await client2.callTool("add_to_cart", { dish_id: "D0003", diet: "veg" });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(McpToolError);
    expect((err as McpToolError).code).toBe("DIET_RESTRICTION");
    await client2.close();
  });

  it("MCP preview fails when the cart violates request-only constraints, and carries the proof when clean", async () => {
    const token = await evalToken({ allergens: [] });
    const client = new TwiggyMcpClient(baseUrl, token);
    await client.connect();
    await client.listTools();
    await client.callTool("add_to_cart", { dish_id: "D0002", quantity: 1 }); // peanut dish, clean profile
    let err: unknown = null;
    try {
      await client.callTool("preview_order", { avoid_allergens: ["peanut"] });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(McpToolError);
    expect((err as McpToolError).code).toBe("ALLERGEN_RESTRICTION");

    // Clean preview includes the proof.
    const preview = (await client.callTool("preview_order", { max_eta_minutes: 60 })) as {
      constraintProof?: { source: string; eta: { withinLimitMinutes: number | null; status: string } };
    };
    expect(preview.constraintProof?.source).toBe("twiggy_backend");
    expect(preview.constraintProof?.eta.withinLimitMinutes).toBe(60);
    await client.close();
  });
});
