import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { and, eq } from "drizzle-orm";
import {
  cartItems, carts, createDb, dishes, ingestDataset, orderConfirmations, orderItems, orderStatusEvents, orders,
  restaurants, type Db,
} from "@tg/database";
import { buildApp } from "../src/app.js";

/**
 * Property/invariant tests over real PostgreSQL. Each property is checked
 * after one or more real API operations; randomized parameters are generated
 * deterministically (seeded) so failures are reproducible.
 */
const testUrl =
  process.env.DATABASE_URL_TEST ??
  (process.env.DATABASE_URL ? process.env.DATABASE_URL.replace(/\/[^/?]+(\?.*)?$/, "/twiggy_test") : "postgres://twiggy:twiggy_dev_password@localhost:5433/twiggy_test");

let db: Db;
let pool: Awaited<ReturnType<typeof createDb>>["pool"];
let app: Awaited<ReturnType<typeof buildApp>>;
const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(here, "../../../packages/database/migrations");

const fixtureRestaurants = [
  { id: "R001", name: "Prop Fixture", city: "Pune", cuisine: "Biryani", description: "Prop.", lat: 18.52, lng: 73.86, rating: 4.5, open_hours: "10:00-23:00", is_open: true, price_band: 2 },
  { id: "R002", name: "Prop Second", city: "Pune", cuisine: "Chinese", description: "Prop two.", lat: 18.53, lng: 73.87, rating: 4.0, open_hours: "10:00-23:00", is_open: true, price_band: 1 },
];
const fixtureDishes = [
  { id: "D0001", restaurant_id: "R001", name: "Safe Bowl", veg_type: "veg", jain_friendly: true, spice_level: 1, allergens: [], price: 150, prep_minutes: 10, rating: 4.0 },
  { id: "D0002", restaurant_id: "R001", name: "Dairy Curry", veg_type: "veg", jain_friendly: false, spice_level: 2, allergens: ["dairy"], price: 220, prep_minutes: 12, rating: 4.1 },
  { id: "D0003", restaurant_id: "R001", name: "Meat Plate", veg_type: "nonveg", jain_friendly: false, spice_level: 5, allergens: [], price: 300, prep_minutes: 20, rating: 4.2 },
  { id: "D0004", restaurant_id: "R002", name: "Other Bowl", veg_type: "veg", jain_friendly: false, spice_level: 2, allergens: [], price: 180, prep_minutes: 12, rating: 4.3 },
];

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function reset() {
  await db.execute(`TRUNCATE TABLE conversation_messages, conversations, order_status_events, order_items, orders,
    order_confirmations, cart_items, carts, dish_allergens, dishes, restaurants, addresses, auth_tokens,
    user_allergens, profiles, users RESTART IDENTITY CASCADE` as never);
  await ingestDataset(db, { restaurants: fixtureRestaurants, dishes: fixtureDishes });
}

beforeAll(async () => {
  const created = createDb(testUrl);
  db = created.db;
  pool = created.pool;
  await migrate(db, { migrationsFolder });
  app = await buildApp(db);
});
afterAll(async () => {
  await app?.close();
  await pool?.end();
});
beforeEach(async () => {
  await reset();
});

const authH = (t: string) => ({ Authorization: `Bearer ${t}`, "Content-Type": "application/json" });
async function evalToken(over: Record<string, unknown> = {}) {
  const res = await app.inject({
    method: "POST", url: "/api/eval/token",
    payload: { diet: "veg", allergens: [], city: "Pune", budget: 100000, ...over },
  });
  expect(res.statusCode).toBe(201);
  return (res.json() as { token: string }).token;
}
async function add(token: string, dishId: string, quantity = 1) {
  return app.inject({ method: "POST", url: "/api/cart/items", headers: authH(token), payload: { dishId, quantity } });
}
async function previewPlace(token: string) {
  const pv = await app.inject({ method: "POST", url: "/api/cart/preview", headers: authH(token), payload: {} });
  expect(pv.statusCode).toBe(200);
  const tokenValue = (pv.json() as { confirmationToken: string }).confirmationToken;
  const placed = await app.inject({ method: "POST", url: "/api/orders", headers: authH(token), payload: { confirmationToken: tokenValue } });
  return { placed, tokenValue };
}

describe("invariants", () => {
  it("every order belongs to its authenticated user and items belong to the order; totals equal item sums", async () => {
    const userA = await evalToken();
    const userB = await evalToken();
    await add(userA, "D0001", 2);
    await add(userA, "D0002", 1);
    const { placed } = await previewPlace(userA);
    expect(placed.statusCode).toBe(201);
    const orderId = (placed.json() as { order: { id: string } }).order.id;

    const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
    expect(order).toBeTruthy();
    const ownerRows = await db.select().from(carts).where(eq(carts.userId, order!.userId));
    expect(ownerRows.length).toBeGreaterThan(0);
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
    expect(items.length).toBe(2);
    const itemSum = items.reduce((s, i) => s + i.lineTotalPaise, 0);
    expect(order!.totalPaise).toBe(itemSum);
    expect(order!.subtotalPaise).toBe(itemSum);
    for (const item of items) expect(item.lineTotalPaise).toBe(item.unitPricePaise * item.quantity);

    const crossUserTrack = await app.inject({ method: "GET", url: `/api/orders/${orderId}`, headers: authH(userB) });
    expect(crossUserTrack.statusCode).toBe(404);
  });

  it("every successful placement consumes exactly one confirmation and creates exactly one order", async () => {
    const token = await evalToken();
    await add(token, "D0001");
    const { placed, tokenValue } = await previewPlace(token);
    expect(placed.statusCode).toBe(201);
    const confirmations = await db.select().from(orderConfirmations).where(eq(orderConfirmations.tokenHash, (await import("../src/auth.js")).hashToken(tokenValue)));
    expect(confirmations).toHaveLength(1);
    expect(confirmations[0]?.consumedAt).not.toBeNull();
    const orderRows = await db.select().from(orders);
    expect(orderRows).toHaveLength(1);
  });

  it("no user can mutate another user's cart", async () => {
    const a = await evalToken();
    const b = await evalToken();
    await add(a, "D0001", 2);
    const [cartA] = await db.select().from(carts).where(eq(carts.userId, (await db.select().from(carts))[0]!.userId));
    expect(cartA).toBeTruthy();
    const bPatch = await app.inject({ method: "PATCH", url: "/api/cart/items/D0001", headers: authH(b), payload: { quantity: 9 } });
    expect(bPatch.statusCode).toBe(404);
    const aItems = await db.select().from(cartItems).where(eq(cartItems.cartId, cartA!.id));
    expect(aItems[0]?.quantity).toBe(2);
  });

  it("randomized: no unsafe dish enters a restricted cart, no rejected mutation partially modifies it", async () => {
    const rnd = mulberry32(42);
    const diets = ["veg", "jain", "eggetarian", "nonveg"] as const;
    const allergenSets = [[], ["dairy"], ["peanut"]];
    const dishIds = ["D0001", "D0002", "D0003", "D0004"];
    for (let i = 0; i < 6; i++) {
      const diet = diets[Math.floor(rnd() * diets.length)]!;
      const allergens = allergenSets[Math.floor(rnd() * allergenSets.length)]!;
      const token = await evalToken({ diet, allergens });
      for (let k = 0; k < 4; k++) {
        const dishId = dishIds[Math.floor(rnd() * dishIds.length)]!;
        const qty = 1 + Math.floor(rnd() * 3);
        const before = await db.select().from(cartItems);
        const res = await add(token, dishId, qty);
        const after = await db.select().from(cartItems);
        if (res.statusCode !== 201) {
          expect(after).toEqual(before); // no partial mutation
        } else {
          const [dish] = await db.select().from(dishes).where(eq(dishes.sourceId, dishId));
          const dietOk = diet === "nonveg" ? true : diet === "eggetarian" ? dish!.vegType !== "nonveg" : diet === "jain" ? dish!.vegType === "veg" && dish!.jainFriendly : dish!.vegType === "veg";
          expect(dietOk).toBe(true);
          for (const allergen of allergens) expect(dish!.allergens).not.toContain(allergen);
        }
      }
    }
  });

  it("checkout cannot violate the cart budget ceiling; terminal states never transition again", async () => {
    const token = await evalToken({ budget: 100000 });
    await add(token, "D0001", 1);
    // Persist a valid tighter ceiling (₹400) with a successful mutation.
    const ceilingAdd = await app.inject({ method: "POST", url: "/api/cart/items", headers: authH(token), payload: { dishId: "D0001", quantity: 1, budget: 400 } });
    expect(ceilingAdd.statusCode).toBe(201);
    expect((ceilingAdd.json() as { cart: { budgetCeilingPaise: number } }).cart.budgetCeilingPaise).toBe(40000);
    // A mutation that would exceed the persisted ceiling is rejected and changes nothing.
    const overAdd = await app.inject({ method: "POST", url: "/api/cart/items", headers: authH(token), payload: { dishId: "D0001", quantity: 2 } });
    expect(overAdd.statusCode).toBe(409);
    expect((overAdd.json() as { error: { code: string } }).error.code).toBe("BUDGET_EXCEEDED");
    const stillTwo = await db.select().from(cartItems);
    expect(stillTwo.reduce((s, i) => s + i.quantity, 0)).toBe(2);
    // The persisted ceiling also guards against direct DB tampering at preview/placement.
    await db.update(cartItems).set({ quantity: 3 }); // 3 × ₹150 = ₹450 > ₹400
    const pv = await app.inject({ method: "POST", url: "/api/cart/preview", headers: authH(token), payload: {} });
    expect(pv.statusCode).toBe(409);
    expect((pv.json() as { error: { code: string } }).error.code).toBe("BUDGET_EXCEEDED");

    const token2 = await evalToken();
    await add(token2, "D0001");
    const { placed } = await previewPlace(token2);
    const orderId = (placed.json() as { order: { id: string } }).order.id;
    const cancel = await app.inject({ method: "POST", url: `/api/orders/${orderId}/cancel`, headers: authH(token2), payload: {} });
    expect(cancel.statusCode).toBe(200);
    const again = await app.inject({ method: "POST", url: `/api/orders/${orderId}/cancel`, headers: authH(token2), payload: {} });
    expect(again.statusCode).toBe(409);
    const events = await db.select().from(orderStatusEvents).where(and(eq(orderStatusEvents.orderId, orderId)));
    expect(events.filter((e) => e.status === "cancelled")).toHaveLength(1);
  });

  it("concurrent placements on one confirmation: exactly one order row (5 parallel attempts)", async () => {
    const token = await evalToken();
    await add(token, "D0001");
    const pv = await app.inject({ method: "POST", url: "/api/cart/preview", headers: authH(token), payload: {} });
    const tokenValue = (pv.json() as { confirmationToken: string }).confirmationToken;
    const attempts = await Promise.all(
      Array.from({ length: 5 }, () =>
        app.inject({ method: "POST", url: "/api/orders", headers: authH(token), payload: { confirmationToken: tokenValue } }),
      ),
    );
    expect(attempts.filter((r) => r.statusCode === 201)).toHaveLength(1);
    expect(await db.select().from(orders)).toHaveLength(1);
  });

  it("restaurant FK integrity: every order's restaurant exists and is a dataset id", async () => {
    const token = await evalToken();
    await add(token, "D0004"); // R002
    await previewPlace(token);
    const rows = await db.select().from(orders);
    for (const row of rows) {
      const [restaurant] = await db.select().from(restaurants).where(eq(restaurants.sourceId, row.restaurantId));
      expect(restaurant).toBeTruthy();
    }
  });
});
