import { and, asc, eq, notInArray } from "drizzle-orm";
import type { OrderStatus } from "@tg/database";
import { orderItems, orderStatusEvents, orders, restaurants, type Db } from "@tg/database";
import { conflict, notFound } from "./errors.js";
import type { Executor } from "./context.js";

/**
 * Simulated lifecycle: PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED.
 * Progress is a pure function of placed_at + elapsed time, persisted as status
 * events. No process-local timer is the source of truth: any process can
 * recompute and materialise due transitions, so restarts are harmless.
 * Total cycle is configurable (ORDER_SIM_CYCLE_MS, default 120s for demos).
 */
const STAGES: { status: OrderStatus; fraction: number }[] = [
  { status: "accepted", fraction: 0.15 },
  { status: "preparing", fraction: 0.4 },
  { status: "out_for_delivery", fraction: 0.7 },
  { status: "delivered", fraction: 1 },
];
const SEQUENCE: OrderStatus[] = ["placed", "accepted", "preparing", "out_for_delivery", "delivered"];

export function simCycleMs(): number {
  const raw = Number(process.env.ORDER_SIM_CYCLE_MS ?? 120000);
  return Number.isFinite(raw) && raw > 0 ? raw : 120000;
}
export function stageDueAt(placedAt: Date, status: OrderStatus): Date | null {
  const stage = STAGES.find((s) => s.status === status);
  if (!stage) return null;
  return new Date(placedAt.getTime() + stage.fraction * simCycleMs());
}

type OrderRow = typeof orders.$inferSelect;

async function advanceLocked(tx: Executor, order: OrderRow): Promise<OrderRow> {
  if (order.status === "delivered" || order.status === "cancelled") return order;
  const events = await tx.select().from(orderStatusEvents).where(eq(orderStatusEvents.orderId, order.id));
  const done = new Set(events.map((e) => e.status));
  const now = Date.now();
  let latest: OrderStatus | null = null;
  for (const stage of STAGES) {
    const dueAt = stageDueAt(order.placedAt, stage.status);
    if (dueAt && dueAt.getTime() <= now && !done.has(stage.status)) {
      await tx.insert(orderStatusEvents).values({
        orderId: order.id,
        status: stage.status,
        note: "Simulated progression",
        createdAt: dueAt,
      });
      latest = stage.status;
    }
  }
  if (latest) {
    const [updated] = await tx
      .update(orders)
      .set({ status: latest, updatedAt: new Date() })
      .where(eq(orders.id, order.id))
      .returning();
    return updated ?? order;
  }
  return order;
}

export async function advanceAllDue(db: Db, userId?: string): Promise<void> {
  const where = userId
    ? and(eq(orders.userId, userId), notInArray(orders.status, ["delivered", "cancelled"]))
    : notInArray(orders.status, ["delivered", "cancelled"]);
  const rows = await db.select({ id: orders.id }).from(orders).where(where).limit(200);
  for (const row of rows) {
    await db.transaction(async (tx) => {
      const [order] = await tx.select().from(orders).where(eq(orders.id, row.id)).for("update").limit(1);
      if (order) await advanceLocked(tx, order);
    });
  }
}

async function orderView(db: Executor, order: OrderRow) {
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(asc(orderItems.dishId));
  const events = await db
    .select()
    .from(orderStatusEvents)
    .where(eq(orderStatusEvents.orderId, order.id))
    .orderBy(asc(orderStatusEvents.createdAt));
  const [restaurant] = await db.select().from(restaurants).where(eq(restaurants.sourceId, order.restaurantId)).limit(1);
  const snapshot = order.deliveryAddressSnapshot as { eta?: { etaMinutes?: number } };
  const idx = SEQUENCE.indexOf(order.status as OrderStatus);
  const nextStage =
    order.status === "cancelled" || order.status === "delivered" || idx < 0
      ? null
      : (() => {
          const next = SEQUENCE[idx + 1];
          return next ? { status: next, expectedAt: stageDueAt(order.placedAt, next) } : null;
        })();
  return {
    order: {
      id: order.id,
      status: order.status,
      simulator: "simulated" as const,
      restaurant: restaurant
        ? { id: restaurant.sourceId, name: restaurant.name, city: restaurant.city, cuisine: restaurant.cuisine }
        : null,
      subtotalPaise: order.subtotalPaise,
      totalPaise: order.totalPaise,
      currency: order.currency,
      etaMinutes: snapshot.eta?.etaMinutes ?? null,
      expectedDeliveryAt: order.expectedDeliveryAt,
      placedAt: order.placedAt,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      delivery: order.deliveryAddressSnapshot,
      items: items.map((i) => ({
        dishId: i.dishId,
        name: i.dishNameSnapshot,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
        lineTotalPaise: i.lineTotalPaise,
      })),
    },
    history: events.map((e) => ({ status: e.status, note: e.note, at: e.createdAt })),
    nextStage,
    etaMinutes: snapshot.eta?.etaMinutes ?? null,
    expectedDeliveryAt: order.expectedDeliveryAt,
  };
}

export async function trackOrder(db: Db, userId: string, orderId: string) {
  const advanced = await db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
      .for("update")
      .limit(1);
    if (!order) return null;
    return advanceLocked(tx, order);
  });
  if (!advanced) throw notFound("ORDER_NOT_FOUND", "Order not found", { orderId });
  return orderView(db, advanced);
}

export async function listOrders(db: Db, userId: string, page: number, limit: number) {
  await advanceAllDue(db, userId);
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, userId))
    .orderBy(asc(orders.placedAt));
  const total = rows.length;
  const slice = rows.slice().reverse().slice((page - 1) * limit, page * limit).reverse();
  const views = await Promise.all(slice.map((o) => orderView(db, o)));
  return { orders: views.map((v) => v.order), pagination: { page, limit, total } };
}

/** Cancellation policy: allowed only while PLACED or ACCEPTED (before preparation starts). */
export const CANCELLABLE_STATUSES: OrderStatus[] = ["placed", "accepted"];

export async function cancelOrder(db: Db, userId: string, orderId: string, reason?: string) {
  const updated = await db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
      .for("update")
      .limit(1);
    if (!order) return null;
    const current = await advanceLocked(tx, order);
    if (!CANCELLABLE_STATUSES.includes(current.status as OrderStatus)) {
      throw conflict("INVALID_STATE", `Order in state ${current.status} cannot be cancelled`, {
        currentStatus: current.status,
        cancellableStatuses: CANCELLABLE_STATUSES,
      });
    }
    const now = new Date();
    await tx.insert(orderStatusEvents).values({
      orderId: order.id,
      status: "cancelled",
      note: reason ? `Cancelled by user: ${reason}` : "Cancelled by user",
      createdAt: now,
    });
    const [row] = await tx
      .update(orders)
      .set({ status: "cancelled", updatedAt: now })
      .where(eq(orders.id, order.id))
      .returning();
    return row ?? null;
  });
  if (!updated) throw notFound("ORDER_NOT_FOUND", "Order not found", { orderId });
  return orderView(db, updated);
}
