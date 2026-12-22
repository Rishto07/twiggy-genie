import { and, asc, eq } from "drizzle-orm";
import type { Diet } from "@tg/contracts";
import { effectiveBudgetPaise, normalizeAllergens, pricingBreakdown, stricterDiet, validateQuantity } from "@tg/domain";
import { cartItems, carts, dishes, restaurants, type Db } from "@tg/database";
import { getUserContext, type Executor, type UserContext } from "./context.js";
import { conflict, notFound, unprocessable } from "./errors.js";
import { buildConstraintProof } from "./proof.js";
import { assertDishSafe, evaluateDish, type DishRow } from "./safety.js";
import { restaurantView } from "./catalogue.js";
import { estimateEta } from "@tg/domain";

/** Caller-tightenings that can only make restrictions stricter, never looser. */
export interface CartLimits {
  allergens?: readonly string[];
  diet?: Diet | null;
  maxEtaMinutes?: number | null;
}

export type CartRow = typeof carts.$inferSelect;

export async function getActiveCart(exec: Executor, userId: string): Promise<CartRow | null> {
  const [cart] = await exec
    .select()
    .from(carts)
    .where(and(eq(carts.userId, userId), eq(carts.status, "active")))
    .limit(1);
  return cart ?? null;
}

async function getOrCreateCart(exec: Executor, userId: string): Promise<CartRow> {
  const existing = await getActiveCart(exec, userId);
  if (existing) return existing;
  const [created] = await exec.insert(carts).values({ userId, status: "active" }).returning();
  if (!created) throw new Error("Could not create cart");
  return created;
}

interface LoadedItem {
  dish: DishRow;
  quantity: number;
  unitPricePaise: number;
}

export async function loadCartItems(exec: Executor, cartId: string): Promise<LoadedItem[]> {
  const rows = await exec
    .select({ item: cartItems, dish: dishes })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.sourceId))
    .where(eq(cartItems.cartId, cartId))
    .orderBy(asc(cartItems.dishId));
  return rows.map((r) => ({ dish: r.dish, quantity: r.item.quantity, unitPricePaise: r.item.unitPricePaise }));
}

export async function cartView(db: Db, userId: string, limits: CartLimits = {}) {
  const ctx = await getUserContext(db, userId);
  const requestAllergens = normalizeAllergens([...(limits.allergens ?? [])]);
  const effectiveDiet = stricterDiet(ctx.diet, limits.diet ?? null);
  const cart = await getActiveCart(db, userId);
  if (!cart) {
    const emptyPricing = pricingBreakdown([]);
    return {
      cart: null,
      budget: {
        profileBudgetPaise: ctx.budgetPaise,
        cartCeilingPaise: null,
        effectiveBudgetPaise: ctx.budgetPaise,
        remainingBudgetPaise: ctx.budgetPaise,
      },
      items: [],
      restaurant: null,
      pricing: emptyPricing,
      eta: null,
      constraintProof: buildConstraintProof({
        ctx,
        items: [],
        restaurant: null,
        eta: null,
        totalPaise: 0,
        ceilingPaise: ctx.budgetPaise,
        requestAllergens,
        requestDiet: effectiveDiet,
        maxEtaMinutes: limits.maxEtaMinutes ?? null,
      }),
    };
  }
  const items = await loadCartItems(db, cart.id);
  let restaurant = null;
  let eta = null;
  if (cart.restaurantId) {
    const [row] = await db.select().from(restaurants).where(eq(restaurants.sourceId, cart.restaurantId)).limit(1);
    if (row) {
      restaurant = restaurantView(row);
      eta = estimateEta({
        prepMinutes: items.length ? Math.max(...items.map((i) => i.dish.prepMinutes)) : 10,
        restaurant: { lat: Number(row.lat), lng: Number(row.lng) },
        userCoords: ctx.delivery.coords,
        userCity: ctx.city,
      });
    }
  }
  const pricingForBudget = pricingBreakdown(items.map((i) => ({ unitPricePaise: i.unitPricePaise, quantity: i.quantity })));
  const effectiveBudget = effectiveCartBudgetPaise(ctx, cart.budgetCeilingPaise);
  return {
    cart: { id: cart.id, restaurantId: cart.restaurantId, version: cart.version, status: cart.status, budgetCeilingPaise: cart.budgetCeilingPaise },
    budget: {
      profileBudgetPaise: ctx.budgetPaise,
      cartCeilingPaise: cart.budgetCeilingPaise,
      effectiveBudgetPaise: effectiveBudget,
      remainingBudgetPaise: effectiveBudget === null ? null : effectiveBudget - pricingForBudget.totalPaise,
    },
    restaurant,
    eta,
    items: items.map((i) => {
      const compat = evaluateDish(ctx, i.dish, requestAllergens, effectiveDiet);
      return {
        dishId: i.dish.sourceId,
        name: i.dish.name,
        vegType: i.dish.vegType,
        jainFriendly: i.dish.jainFriendly,
        allergens: i.dish.allergens,
        allergyInfoUnknown: i.dish.allergyInfoUnknown,
        dietCompatible: compat.dietCompatible,
        allergenSafe: compat.allergenSafe,
        prepMinutes: i.dish.prepMinutes,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
        lineTotalPaise: i.unitPricePaise * i.quantity,
      };
    }),
    pricing: pricingBreakdown(items.map((i) => ({ unitPricePaise: i.unitPricePaise, quantity: i.quantity }))),
    constraintProof: buildConstraintProof({
      ctx,
      items,
      restaurant: restaurant ? { sourceId: restaurant.id, isOpen: restaurant.isOpen } : null,
      eta,
      totalPaise: pricingBreakdown(items.map((i) => ({ unitPricePaise: i.unitPricePaise, quantity: i.quantity }))).totalPaise,
      ceilingPaise: effectiveBudget,
      requestAllergens,
      requestDiet: effectiveDiet,
      maxEtaMinutes: limits.maxEtaMinutes ?? null,
    }),
  };
}

/**
 * Effective ceiling = min(profile budget, persisted cart ceiling, request budget).
 * A request budget can only tighten; the cart ceiling persists across calls so a
 * later tool call cannot silently discard a previously established lower limit.
 */
export function effectiveCartBudgetPaise(
  ctx: UserContext,
  cartCeilingPaise: number | null | undefined,
  requestBudgetPaise?: number | null,
): number | null {
  return effectiveBudgetPaise(effectiveBudgetPaise(ctx.budgetPaise, cartCeilingPaise ?? null), requestBudgetPaise ?? null);
}

function assertWithinBudget(ctx: UserContext, totalPaise: number, cartCeilingPaise?: number | null, requestBudgetPaise?: number | null): void {
  const budgetPaise = effectiveCartBudgetPaise(ctx, cartCeilingPaise, requestBudgetPaise);
  if (budgetPaise !== null && totalPaise > budgetPaise) {
    throw conflict("BUDGET_EXCEEDED", "Cart total exceeds your budget", { totalPaise, budgetPaise });
  }
}

function mergedCeiling(existing: number | null, request?: number | null): number | null {
  if (request === null || request === undefined) return existing;
  return existing === null ? request : Math.min(existing, request);
}

async function loadDishOr404(exec: Executor, dishId: string): Promise<DishRow> {
  const [dish] = await exec.select().from(dishes).where(eq(dishes.sourceId, dishId)).limit(1);
  if (!dish) throw notFound("DISH_NOT_FOUND", "Dish not found", { dishId });
  return dish;
}

async function assertRestaurantOpen(exec: Executor, restaurantId: string): Promise<void> {
  const [restaurant] = await exec.select().from(restaurants).where(eq(restaurants.sourceId, restaurantId)).limit(1);
  if (!restaurant) throw notFound("RESTAURANT_NOT_FOUND", "Restaurant not found", { restaurantId });
  if (!restaurant.isOpen) throw conflict("RESTAURANT_CLOSED", "Restaurant is closed", { restaurantId });
}

export async function addCartItem(
  db: Db,
  userId: string,
  input: {
    dishId: string;
    quantity: number;
    budgetPaise?: number | null;
    /** Request-only tightenings (e.g. Genie conversation): additive to profile, never looser. */
    avoidAllergens?: readonly string[];
    diet?: Diet | null;
  },
) {
  try {
    validateQuantity(input.quantity);
  } catch {
    throw unprocessable("INVALID_QUANTITY", "Quantity must be an integer between 1 and 99", { quantity: input.quantity });
  }
  await db.transaction(async (tx) => {
    const ctx = await getUserContext(tx, userId);
    const dish = await loadDishOr404(tx, input.dishId);
    await assertRestaurantOpen(tx, dish.restaurantId);
    // Deterministic gate: profile restrictions plus any caller-supplied tightenings.
    const effectiveDiet = stricterDiet(ctx.diet, input.diet ?? null);
    const compat = evaluateDish(ctx, dish, normalizeAllergens([...(input.avoidAllergens ?? [])]), effectiveDiet);
    if (!compat.suitable) {
      const first = compat.reasons[0] ?? { code: "DISH_UNSUITABLE", message: "Dish is unsuitable" };
      throw unprocessable(first.code, first.message, { dishId: input.dishId });
    }

    let cart = await getActiveCart(tx, userId);
    if (cart?.restaurantId && cart.restaurantId !== dish.restaurantId) {
      const existing = await loadCartItems(tx, cart.id);
      if (existing.length > 0) {
        throw conflict("CART_CONFLICT", "Cart already contains items from another restaurant", {
          currentRestaurantId: cart.restaurantId,
          dishRestaurantId: dish.restaurantId,
        });
      }
    }
    if (!cart) cart = await getOrCreateCart(tx, userId);

    const items = await loadCartItems(tx, cart.id);
    const existingLine = items.find((i) => i.dish.sourceId === dish.sourceId);
    const newQty = (existingLine?.quantity ?? 0) + input.quantity;
    if (newQty > 99) throw unprocessable("INVALID_QUANTITY", "Line quantity cannot exceed 99");

    const hypothetical = items.map((i) =>
      i.dish.sourceId === dish.sourceId
        ? { unitPricePaise: i.unitPricePaise, quantity: newQty }
        : { unitPricePaise: i.unitPricePaise, quantity: i.quantity },
    );
    if (!existingLine) hypothetical.push({ unitPricePaise: dish.pricePaise, quantity: input.quantity });
    assertWithinBudget(ctx, pricingBreakdown(hypothetical).totalPaise, cart.budgetCeilingPaise, input.budgetPaise);

    if (existingLine) {
      await tx
        .update(cartItems)
        .set({ quantity: newQty, updatedAt: new Date() })
        .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dish.sourceId)));
    } else {
      await tx.insert(cartItems).values({
        cartId: cart.id,
        dishId: dish.sourceId,
        quantity: input.quantity,
        unitPricePaise: dish.pricePaise,
      });
    }
    await tx
      .update(carts)
      .set({
        restaurantId: dish.restaurantId,
        budgetCeilingPaise: mergedCeiling(cart.budgetCeilingPaise, input.budgetPaise),
        version: cart.version + 1,
        updatedAt: new Date(),
      })
      .where(eq(carts.id, cart.id));
  });
  return cartView(db, userId);
}

export async function setCartItemQuantity(db: Db, userId: string, dishId: string, quantity: number, budgetPaise?: number | null) {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 99) {
    throw unprocessable("INVALID_QUANTITY", "Quantity must be an integer between 0 and 99", { quantity });
  }
  await db.transaction(async (tx) => {
    const cart = await getActiveCart(tx, userId);
    if (!cart) throw notFound("DISH_NOT_IN_CART", "Dish is not in cart", { dishId });
    const items = await loadCartItems(tx, cart.id);
    const line = items.find((i) => i.dish.sourceId === dishId);
    if (!line) throw notFound("DISH_NOT_IN_CART", "Dish is not in cart", { dishId });
    if (quantity === 0) {
      await tx.delete(cartItems).where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dishId)));
    } else {
      // Quantity changes re-run the full safety gate (spec: checks at mutation points).
      const ctx = await getUserContext(tx, userId);
      await assertRestaurantOpen(tx, line.dish.restaurantId);
      assertDishSafe(ctx, line.dish);
      const hypothetical = items.map((i) =>
        i.dish.sourceId === dishId
          ? { unitPricePaise: i.unitPricePaise, quantity }
          : { unitPricePaise: i.unitPricePaise, quantity: i.quantity },
      );
      assertWithinBudget(ctx, pricingBreakdown(hypothetical).totalPaise, cart.budgetCeilingPaise, budgetPaise);
      await tx
        .update(cartItems)
        .set({ quantity, updatedAt: new Date() })
        .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dishId)));
    }
    await tx
      .update(carts)
      .set({ budgetCeilingPaise: mergedCeiling(cart.budgetCeilingPaise, budgetPaise), version: cart.version + 1, updatedAt: new Date() })
      .where(eq(carts.id, cart.id));
  });
  return cartView(db, userId);
}

export async function removeCartItem(db: Db, userId: string, dishId: string) {
  return setCartItemQuantity(db, userId, dishId, 0);
}

export async function clearCart(db: Db, userId: string) {
  await db.transaction(async (tx) => {
    const cart = await getActiveCart(tx, userId);
    if (!cart) return;
    const items = await loadCartItems(tx, cart.id);
    if (items.length === 0) return;
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await tx
      .update(carts)
      .set({ restaurantId: null, version: cart.version + 1, updatedAt: new Date() })
      .where(eq(carts.id, cart.id));
  });
  return cartView(db, userId);
}
