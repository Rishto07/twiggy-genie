import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  addCartItemSchema, cancelOrderSchema, confirmationTokenSchema, placeOrderSchema,
  previewOrderSchema, searchQuerySchema, setQuantitySchema,
} from "@tg/contracts";
import type { Db } from "@tg/database";
import { assertCookieCsrf, resolveIdentity } from "../auth-context.js";
import { CommerceError } from "./errors.js";
import { getMenu, searchRestaurants } from "./catalogue.js";
import { addCartItem, cartView, clearCart, removeCartItem, setCartItemQuantity } from "./cart.js";
import { confirmHighValue, placeOrder, previewOrder } from "./checkout.js";
import { cancelOrder, listOrders, trackOrder } from "./orders.js";

const uuidParam = z.object({ id: z.string().uuid() });
const dishParam = z.object({ dishId: z.string().regex(/^D\d+$/) });
const restaurantParam = z.object({ id: z.string().regex(/^R\d+$/) });
const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export function registerCommerceRoutes(app: FastifyInstance, db: Db): void {
  async function requireAuth(req: FastifyRequest): Promise<string> {
    const identity = await resolveIdentity(db, req);
    if (!identity) throw new CommerceError("UNAUTHORIZED", 401, "Authentication required");
    assertCookieCsrf(req, identity.via);
    req.userId = identity.userId;
    return identity.userId;
  }

  app.get("/api/restaurants", async (req) => {
    const userId = await requireAuth(req);
    return searchRestaurants(db, userId, searchQuerySchema.parse(req.query));
  });

  app.get("/api/restaurants/:id/menu", async (req) => {
    const userId = await requireAuth(req);
    const { id } = restaurantParam.parse(req.params);
    return getMenu(db, userId, id);
  });

  app.get("/api/cart", async (req) => cartView(db, await requireAuth(req)));

  app.post("/api/cart/items", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (req, reply) => {
    const userId = await requireAuth(req);
    const body = addCartItemSchema.parse(req.body);
    const view = await addCartItem(db, userId, { ...body, budgetPaise: body.budget !== undefined ? body.budget * 100 : null });
    return reply.status(201).send(view);
  });

  app.patch("/api/cart/items/:dishId", async (req) => {
    const userId = await requireAuth(req);
    const { dishId } = dishParam.parse(req.params);
    const body = setQuantitySchema.parse(req.body);
    return setCartItemQuantity(db, userId, dishId, body.quantity, body.budget !== undefined ? body.budget * 100 : null);
  });

  app.delete("/api/cart/items/:dishId", async (req) => {
    const userId = await requireAuth(req);
    const { dishId } = dishParam.parse(req.params);
    return removeCartItem(db, userId, dishId);
  });

  app.delete("/api/cart", async (req) => clearCart(db, await requireAuth(req)));

  app.post("/api/cart/preview", async (req) => {
    const userId = await requireAuth(req);
    return previewOrder(db, userId, previewOrderSchema.parse(req.body ?? {}));
  });

  app.post("/api/cart/preview/high-value-confirmation", async (req) => {
    const userId = await requireAuth(req);
    const body = confirmationTokenSchema.parse(req.body);
    return confirmHighValue(db, userId, body.confirmationToken);
  });

  app.post("/api/orders", async (req, reply) => {
    const userId = await requireAuth(req);
    const body = placeOrderSchema.parse(req.body);
    const order = await placeOrder(db, userId, body.confirmationToken);
    return reply.status(201).send(order);
  });

  app.get("/api/orders", async (req) => {
    const userId = await requireAuth(req);
    const { page, limit } = paginationQuery.parse(req.query);
    return listOrders(db, userId, page, limit);
  });

  app.get("/api/orders/:id", async (req) => {
    const userId = await requireAuth(req);
    const { id } = uuidParam.parse(req.params);
    return trackOrder(db, userId, id);
  });

  app.post("/api/orders/:id/cancel", async (req) => {
    const userId = await requireAuth(req);
    const { id } = uuidParam.parse(req.params);
    const body = cancelOrderSchema.parse(req.body ?? {});
    return cancelOrder(db, userId, id, body.reason);
  });
}
