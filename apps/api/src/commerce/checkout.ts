import { createHash, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  effectiveBudgetPaise, estimateEta, normalizeAllergens, pricingBreakdown, requiresHighValueConfirmation, stricterDiet, type LatLng,
} from "@tg/domain";
import type { Diet } from "@tg/contracts";
import { cartItems, carts, dishes, orderConfirmations, orderItems, orderStatusEvents, orders, restaurants, type Db } from "@tg/database";
import { deliveryHash, getUserContext, profileHash, type UserContext } from "./context.js";
import { conflict, unprocessable } from "./errors.js";
import { getActiveCart, loadCartItems } from "./cart.js";
import { buildConstraintProof } from "./proof.js";
import { assertDishSafe, evaluateDish } from "./safety.js";
import { restaurantView } from "./catalogue.js";

export function confirmationTtlMs(): number {
  const raw = Number(process.env.CONFIRMATION_TTL_MS ?? 5 * 60 * 1000);
  return Number.isFinite(raw) && raw > 0 ? raw : 5 * 60 * 1000;
}
function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}
function latLng(row: { lat: string; lng: string }): LatLng {
  return { lat: Number(row.lat), lng: Number(row.lng) };
}

async function loadCheckoutState(db: Db, userId: string) {
  const ctx = await getUserContext(db, userId);
  const cart = await getActiveCart(db, userId);
  if (!cart) throw conflict("EMPTY_CART", "Cart is empty");
  const items = await loadCartItems(db, cart.id);
  if (items.length === 0 || !cart.restaurantId) throw conflict("EMPTY_CART", "Cart is empty");
  const [restaurant] = await db.select().from(restaurants).where(eq(restaurants.sourceId, cart.restaurantId)).limit(1);
  if (!restaurant) throw conflict("RESTAURANT_NOT_FOUND", "Restaurant not found");
  if (!restaurant.isOpen) throw conflict("RESTAURANT_CLOSED", "Restaurant is closed", { restaurantId: cart.restaurantId });
  for (const item of items) assertDishSafe(ctx, item.dish);
  const pricing = pricingBreakdown(items.map((i) => ({ unitPricePaise: i.unitPricePaise, quantity: i.quantity })));
  const eta = estimateEta({
    prepMinutes: Math.max(...items.map((i) => i.dish.prepMinutes)),
    restaurant: latLng(restaurant),
    userCoords: ctx.delivery.coords,
    userCity: ctx.city,
  });
  return { ctx, cart, items, restaurant, pricing, eta };
}

export async function previewOrder(
  db: Db,
  userId: string,
  input: {
    budget?: number;
    /** Request-only tightenings: validated here so placement (which requires a
     *  valid preview) can never bypass them for the calling agent. */
    avoidAllergens?: readonly string[];
    diet?: Diet | null;
    maxEtaMinutes?: number | null;
  },
) {
  const { ctx, cart, items, restaurant, pricing, eta } = await loadCheckoutState(db, userId);
  const requestAllergens = normalizeAllergens([...(input.avoidAllergens ?? [])]);
  const effectiveDiet = stricterDiet(ctx.diet, input.diet ?? null);
  // Hard request-level checks at checkout: unknown or conflicting items block the preview.
  for (const item of items) {
    const compat = evaluateDish(ctx, item.dish, requestAllergens, effectiveDiet);
    if (!compat.suitable) {
      const first = compat.reasons[0] ?? { code: "DISH_UNSUITABLE", message: "Dish is unsuitable" };
      throw unprocessable(first.code, first.message, { dishId: item.dish.sourceId });
    }
  }
  const requestBudgetPaise = input.budget !== undefined ? input.budget * 100 : null;
  const budgetPaise = effectiveBudgetPaise(
    effectiveBudgetPaise(ctx.budgetPaise, cart.budgetCeilingPaise),
    requestBudgetPaise,
  );
  if (budgetPaise !== null && pricing.totalPaise > budgetPaise) {
    throw conflict("BUDGET_EXCEEDED", "Order total exceeds budget", { totalPaise: pricing.totalPaise, budgetPaise });
  }
  const constraintProof = buildConstraintProof({
    ctx,
    items,
    restaurant: { sourceId: restaurant.sourceId, isOpen: restaurant.isOpen },
    eta,
    totalPaise: pricing.totalPaise,
    ceilingPaise: budgetPaise,
    requestAllergens,
    requestDiet: effectiveDiet,
    maxEtaMinutes: input.maxEtaMinutes ?? null,
  });
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + confirmationTtlMs());
  const needsHighValue = requiresHighValueConfirmation(pricing.totalPaise);
  const [confirmation] = await db
    .insert(orderConfirmations)
    .values({
      userId,
      cartId: cart.id,
      cartVersion: cart.version,
      totalPaise: pricing.totalPaise,
      tokenHash: hashSecret(token),
      budgetPaise,
      profileHash: profileHash(ctx),
      deliveryHash: deliveryHash(ctx, restaurant.sourceId),
      requiresHighValue: needsHighValue,
      expiresAt,
    })
    .returning();
  if (!confirmation) throw new Error("Could not create confirmation");
  // Persist a tighten-only request ceiling on the cart so later calls cannot discard it.
  if (requestBudgetPaise !== null) {
    const merged = cart.budgetCeilingPaise === null ? requestBudgetPaise : Math.min(cart.budgetCeilingPaise, requestBudgetPaise);
    if (merged !== cart.budgetCeilingPaise) {
      await db.update(carts).set({ budgetCeilingPaise: merged, updatedAt: new Date() }).where(eq(carts.id, cart.id));
    }
  }
  return {
    confirmationId: confirmation.id,
    confirmationToken: token,
    expiresAt: confirmation.expiresAt,
    cartVersion: cart.version,
    restaurant: restaurantView(restaurant, eta),
    eta,
    delivery: ctx.delivery.snapshot,
    items: items.map((i) => ({
      dishId: i.dish.sourceId,
      name: i.dish.name,
      quantity: i.quantity,
      unitPricePaise: i.unitPricePaise,
      lineTotalPaise: i.unitPricePaise * i.quantity,
    })),
    pricing,
    budgetPaise,
    safetyStatus: "passed" as const,
    requiresHighValueConfirmation: needsHighValue,
    highValueConfirmed: false,
    highValueThresholdPaise: 200000,
    constraintProof,
  };
}

async function loadConfirmation(db: Db, userId: string, token: string) {
  const [confirmation] = await db
    .select()
    .from(orderConfirmations)
    .where(eq(orderConfirmations.tokenHash, hashSecret(token)))
    .limit(1);
  // Cross-user or unknown tokens are indistinguishable (no existence leak).
  if (!confirmation || confirmation.userId !== userId) {
    throw unprocessable("INVALID_CONFIRMATION", "Confirmation is invalid");
  }
  if (confirmation.consumedAt) throw conflict("CONFIRMATION_CONSUMED", "Confirmation has already been used");
  if (confirmation.expiresAt.getTime() <= Date.now()) throw conflict("CONFIRMATION_EXPIRED", "Confirmation has expired");
  return confirmation;
}

export async function confirmHighValue(db: Db, userId: string, token: string) {
  const confirmation = await loadConfirmation(db, userId, token);
  if (!confirmation.requiresHighValue) {
    throw unprocessable("HIGH_VALUE_NOT_REQUIRED", "This order does not require additional high-value confirmation");
  }
  if (!confirmation.highValueConfirmedAt) {
    await db
      .update(orderConfirmations)
      .set({ highValueConfirmedAt: new Date() })
      .where(eq(orderConfirmations.id, confirmation.id));
  }
  return {
    confirmationId: confirmation.id,
    requiresHighValueConfirmation: true,
    highValueConfirmed: true,
    totalPaise: confirmation.totalPaise,
    expiresAt: confirmation.expiresAt,
  };
}

export async function placeOrder(db: Db, userId: string, token: string) {
  const placed = await db.transaction(async (tx) => {
    const [confirmation] = await tx
      .select()
      .from(orderConfirmations)
      .where(eq(orderConfirmations.tokenHash, hashSecret(token)))
      .for("update")
      .limit(1);
    if (!confirmation || confirmation.userId !== userId) {
      throw unprocessable("INVALID_CONFIRMATION", "Confirmation is invalid");
    }
    if (confirmation.consumedAt) throw conflict("CONFIRMATION_CONSUMED", "Confirmation has already been used");
    if (confirmation.expiresAt.getTime() <= Date.now()) throw conflict("CONFIRMATION_EXPIRED", "Confirmation has expired");

    const [cart] = await tx
      .select()
      .from(carts)
      .where(and(eq(carts.id, confirmation.cartId), eq(carts.userId, userId)))
      .for("update")
      .limit(1);
    if (!cart || cart.status !== "active") throw conflict("CART_NOT_ACTIVE", "Cart is no longer active");
    if (cart.version !== confirmation.cartVersion) {
      throw conflict("CONFIRMATION_STALE", "Cart changed after preview; please preview again");
    }
    if (!cart.restaurantId) throw conflict("EMPTY_CART", "Cart is empty");

    const ctx: UserContext = await getUserContext(tx, userId);
    if (profileHash(ctx) !== confirmation.profileHash) {
      throw conflict("CONFIRMATION_STALE", "Profile changed after preview; please preview again", { reason: "profile_changed" });
    }
    if (deliveryHash(ctx, cart.restaurantId) !== confirmation.deliveryHash) {
      throw conflict("CONFIRMATION_STALE", "Delivery context changed after preview; please preview again", { reason: "delivery_changed" });
    }

    const [restaurant] = await tx.select().from(restaurants).where(eq(restaurants.sourceId, cart.restaurantId)).limit(1);
    if (!restaurant) throw conflict("RESTAURANT_NOT_FOUND", "Restaurant not found");
    if (!restaurant.isOpen) throw conflict("RESTAURANT_CLOSED", "Restaurant is closed", { restaurantId: cart.restaurantId });

    const itemRows = await tx
      .select({ item: cartItems, dish: dishes })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.sourceId))
      .where(eq(cartItems.cartId, cart.id));
    if (itemRows.length === 0) throw conflict("EMPTY_CART", "Cart is empty");
    for (const row of itemRows) assertDishSafe(ctx, row.dish);

    // Recompute from *current* catalogue prices; never trust preview or client totals.
    const pricing = pricingBreakdown(
      itemRows.map((r) => ({ unitPricePaise: r.dish.pricePaise, quantity: r.item.quantity })),
    );
    if (pricing.totalPaise !== confirmation.totalPaise) {
      throw conflict("CONFIRMATION_STALE", "Prices changed after preview; please preview again", { reason: "price_changed" });
    }
    if (confirmation.budgetPaise !== null && pricing.totalPaise > confirmation.budgetPaise) {
      throw conflict("BUDGET_EXCEEDED", "Order total exceeds budget", {
        totalPaise: pricing.totalPaise,
        budgetPaise: confirmation.budgetPaise,
      });
    }
    if (cart.budgetCeilingPaise !== null && pricing.totalPaise > cart.budgetCeilingPaise) {
      throw conflict("BUDGET_EXCEEDED", "Order total exceeds the cart budget ceiling", {
        totalPaise: pricing.totalPaise,
        budgetPaise: cart.budgetCeilingPaise,
      });
    }
    if (confirmation.requiresHighValue && !confirmation.highValueConfirmedAt) {
      throw conflict("HIGH_VALUE_CONFIRMATION_REQUIRED", "Orders above ₹2,000 require additional confirmation");
    }

    const eta = estimateEta({
      prepMinutes: Math.max(...itemRows.map((r) => r.dish.prepMinutes)),
      restaurant: latLng(restaurant),
      userCoords: ctx.delivery.coords,
      userCity: ctx.city,
    });
    const now = new Date();
    const [order] = await tx
      .insert(orders)
      .values({
        userId,
        restaurantId: restaurant.sourceId,
        status: "placed",
        subtotalPaise: pricing.subtotalPaise,
        totalPaise: pricing.totalPaise,
        currency: "INR",
        deliveryAddressSnapshot: { ...ctx.delivery.snapshot, eta, restaurantId: restaurant.sourceId },
        expectedDeliveryAt: new Date(now.getTime() + eta.etaMinutes * 60 * 1000),
        placedAt: now,
      })
      .returning();
    if (!order) throw new Error("Order creation failed");

    for (const row of itemRows) {
      await tx.insert(orderItems).values({
        orderId: order.id,
        dishId: row.dish.sourceId,
        dishNameSnapshot: row.dish.name,
        unitPricePaise: row.dish.pricePaise,
        quantity: row.item.quantity,
        lineTotalPaise: row.dish.pricePaise * row.item.quantity,
      });
    }
    await tx.insert(orderStatusEvents).values({ orderId: order.id, status: "placed", note: "Order placed (simulated)", createdAt: now });
    await tx.update(orderConfirmations).set({ consumedAt: now }).where(eq(orderConfirmations.id, confirmation.id));
    await tx
      .update(carts)
      .set({ status: "converted", version: cart.version + 1, updatedAt: now })
      .where(eq(carts.id, cart.id));
    return { orderId: order.id };
  });
  const { trackOrder } = await import("./orders.js");
  return trackOrder(db, userId, placed.orderId);
}
