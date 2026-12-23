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
import { findSafeAlternatives } from "./atlas.js";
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

  // ATLAS safe trade-off explorer: alternatives for an unavailable pick.
  // Hard constraints are filters — an empty list means nothing qualified.
  const alternativesQuery = z
    .object({
      dishId: z.string().regex(/^D\d+$/).optional(),
      restaurantId: z.string().regex(/^R\d+$/).optional(),
      maxEtaMinutes: z.coerce.number().int().positive().max(600).optional(),
      limit: z.coerce.number().int().min(1).max(5).default(3),
      city: z.string().trim().min(1).max(80).optional(),
    })
    .refine((v) => Boolean(v.dishId || v.restaurantId), { message: "dishId or restaurantId is required" });

  app.get("/api/alternatives", async (req) => {
    const userId = await requireAuth(req);
    const q = alternativesQuery.parse(req.query);
    return findSafeAlternatives(db, userId, q);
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

  /**
   * Live order-status stream (SSE). Authenticated subscription, ownership-scoped.
   * The authoritative simulator is polled/advanced server-side; the stream just
   * reports persisted state, so restarts and reconnects are safe. Ends on a
   * terminal status (delivered/cancelled) or client disconnect.
   */
  app.get("/api/orders/:id/events", async (req, reply) => {
    const userId = await requireAuth(req);
    const { id } = uuidParam.parse(req.params);
    await trackOrder(db, userId, id); // ownership check + current state (404 if not owned)
    reply.hijack();
    const headers: Record<string, string> = {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    };
    const origin = req.headers.origin;
    const allowed = (process.env.CORS_ORIGINS ?? "http://127.0.0.1:3000,http://localhost:3000").split(",").map((s) => s.trim());
    if (origin && allowed.includes(origin)) {
      headers["Access-Control-Allow-Origin"] = origin;
      headers["Access-Control-Allow-Credentials"] = "true";
      headers.Vary = "Origin";
    }
    reply.raw.writeHead(200, headers);
    const send = (event: string, data: unknown) => {
      if (!reply.raw.writableEnded) reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    let lastSignature = "";
    let closed = false;
    const cleanup = () => {
      closed = true;
      clearInterval(poll);
      clearInterval(heartbeat);
      clearTimeout(deadline);
      if (!reply.raw.writableEnded) reply.raw.end();
    };
    req.raw.on("close", cleanup);
    const poll = setInterval(() => {
      void (async () => {
        if (closed) return;
        try {
          const view = await trackOrder(db, userId, id);
          const signature = `${view.order.status}:${view.history.length}`;
          if (signature !== lastSignature) {
            lastSignature = signature;
            send("order_status", { order: view.order, history: view.history, nextStage: view.nextStage });
          }
          if (view.order.status === "delivered" || view.order.status === "cancelled") {
            send("order_stream_end", { status: view.order.status });
            cleanup();
          }
        } catch {
          send("order_stream_error", { code: "STREAM_ERROR" });
          cleanup();
        }
      })();
    }, 2000);
    const heartbeat = setInterval(() => {
      if (!closed && !reply.raw.writableEnded) reply.raw.write(`: keep-alive\n\n`);
    }, 15000);
    const deadline = setTimeout(cleanup, 10 * 60 * 1000);
  });

  app.post("/api/orders/:id/cancel", async (req) => {
    const userId = await requireAuth(req);
    const { id } = uuidParam.parse(req.params);
    const body = cancelOrderSchema.parse(req.body ?? {});
    return cancelOrder(db, userId, id, body.reason);
  });
}
