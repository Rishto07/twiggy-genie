import { createHash } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type { Diet } from "@tg/contracts";
import { normalizeAllergens, type LatLng } from "@tg/domain";
import { addresses, profiles, userAllergens, type Db } from "@tg/database";

/** Structural subset shared by Db and transaction handles. */
export type Executor = Pick<Db, "select" | "insert" | "update" | "delete">;

export interface DeliveryContext {
  type: "address" | "city" | "none";
  city: string | null;
  coords: LatLng | null;
  snapshot: Record<string, unknown>;
}

export interface UserContext {
  userId: string;
  diet: Diet | null;
  city: string | null;
  budgetPaise: number | null;
  allergens: string[];
  delivery: DeliveryContext;
}

export async function getUserContext(exec: Executor, userId: string): Promise<UserContext> {
  const [profile] = await exec.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
  const allergenRows = await exec
    .select({ allergen: userAllergens.allergen })
    .from(userAllergens)
    .where(eq(userAllergens.userId, userId));
  const allergens = normalizeAllergens(allergenRows.map((r) => r.allergen));

  const addressRows = await exec
    .select()
    .from(addresses)
    .where(eq(addresses.userId, userId))
    .orderBy(asc(addresses.isDefault), asc(addresses.createdAt));
  // isDefault sorts false<true in ASC, so prefer an explicit default if present.
  const address = addressRows.find((a) => a.isDefault) ?? addressRows[0] ?? null;

  let delivery: DeliveryContext;
  if (address) {
    const lat = address.lat !== null ? Number(address.lat) : null;
    const lng = address.lng !== null ? Number(address.lng) : null;
    delivery = {
      type: "address",
      city: address.city,
      coords: lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null,
      snapshot: {
        type: "address",
        addressId: address.id,
        label: address.label,
        line1: address.line1,
        city: address.city,
      },
    };
  } else if (profile?.city) {
    delivery = {
      type: "city",
      city: profile.city,
      coords: null,
      snapshot: { type: "city", city: profile.city, note: "Evaluation delivery context: city only, no street address on file." },
    };
  } else {
    delivery = { type: "none", city: null, coords: null, snapshot: { type: "none" } };
  }

  return {
    userId,
    diet: profile?.diet ?? null,
    city: delivery.city ?? profile?.city ?? null,
    budgetPaise: profile?.budgetPaise ?? null,
    allergens,
    delivery,
  };
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function profileHash(ctx: UserContext): string {
  return sha256(JSON.stringify([ctx.diet, [...ctx.allergens].sort(), ctx.budgetPaise, ctx.city]));
}

export function deliveryHash(ctx: UserContext, restaurantId: string): string {
  return sha256(JSON.stringify([ctx.delivery.snapshot, restaurantId]));
}
