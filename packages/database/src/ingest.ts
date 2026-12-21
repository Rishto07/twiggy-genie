import { z } from "zod";
import { eq } from "drizzle-orm";
import { normalizeAllergens } from "@tg/domain";
import { dishes, dishAllergens, restaurants, type Db } from "./index.js";

const boolLike = z.union([z.boolean(), z.enum(["true", "false", "True", "False", "TRUE", "FALSE"])])
  .transform((v) => v === true || v === "true" || v === "True" || v === "TRUE");

export const restaurantRecordSchema = z.object({
  id: z.string().regex(/^R\d+$/),
  name: z.string().trim().min(1),
  city: z.string().trim().min(1),
  cuisine: z.string().trim().min(1),
  description: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating: z.number().min(0).max(5),
  open_hours: z.string().regex(/^\d{1,2}:\d{2}-\d{1,2}:\d{2}$/),
  is_open: boolLike,
  price_band: z.number().int().min(1).max(4),
}).strict();

export const dishRecordSchema = z.object({
  id: z.string().regex(/^D\d+$/),
  restaurant_id: z.string().regex(/^R\d+$/),
  name: z.string().trim().min(1),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: boolLike,
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.string()).nullish(),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
}).strict();

export interface IngestionReport {
  sourceRestaurantCount: number;
  importedRestaurantCount: number;
  sourceDishCount: number;
  importedDishCount: number;
  duplicateRestaurantCount: number;
  duplicateDishCount: number;
  invalidRestaurantCount: number;
  invalidDishCount: number;
  orphanDishCount: number;
  dishesWithUnknownAllergyInfo: number;
  dishesWithNoListedAllergens: number;
  relationshipIntegrityOk: boolean;
  invalidRecords: { kind: "restaurant" | "dish"; ref: string; reasons: string[] }[];
}

function duplicates(ids: string[]): number {
  return ids.length - new Set(ids).size;
}

export async function ingestDataset(
  db: Db,
  input: { restaurants: unknown[]; dishes: unknown[] },
): Promise<IngestionReport> {
  const invalidRecords: IngestionReport["invalidRecords"] = [];
  const validRestaurants = [];
  for (const raw of input.restaurants) {
    const parsed = restaurantRecordSchema.safeParse(raw);
    if (!parsed.success) {
      invalidRecords.push({ kind: "restaurant", ref: String((raw as { id?: unknown })?.id ?? "unknown"), reasons: parsed.error.issues.map((i) => i.message) });
    } else {
      validRestaurants.push(parsed.data);
    }
  }
  const validDishesRaw = [];
  for (const raw of input.dishes) {
    const parsed = dishRecordSchema.safeParse(raw);
    if (!parsed.success) {
      invalidRecords.push({ kind: "dish", ref: String((raw as { id?: unknown })?.id ?? "unknown"), reasons: parsed.error.issues.map((i) => i.message) });
    } else {
      validDishesRaw.push(parsed.data);
    }
  }

  // Dedupe within source (last wins), count duplicates explicitly
  const restaurantById = new Map(validRestaurants.map((r) => [r.id, r]));
  const dishById = new Map(validDishesRaw.map((d) => [d.id, d]));
  const restaurantIds = new Set([...restaurantById.keys(), ...(await db.select({ id: restaurants.sourceId }).from(restaurants)).map((r) => r.id)]);

  let importedRestaurants = 0;
  for (const r of restaurantById.values()) {
    await db.insert(restaurants).values({
      sourceId: r.id, name: r.name, city: r.city, cuisine: r.cuisine, description: r.description,
      lat: String(r.lat), lng: String(r.lng), rating: String(r.rating), openHours: r.open_hours,
      isOpen: r.is_open, priceBand: r.price_band,
    }).onConflictDoUpdate({
      target: restaurants.sourceId,
      set: {
        name: r.name, city: r.city, cuisine: r.cuisine, description: r.description,
        lat: String(r.lat), lng: String(r.lng), rating: String(r.rating), openHours: r.open_hours,
        isOpen: r.is_open, priceBand: r.price_band, updatedAt: new Date(),
      },
    });
    importedRestaurants++;
  }

  let importedDishes = 0;
  let orphanDishCount = 0;
  let unknownCount = 0;
  let noListedCount = 0;
  for (const d of dishById.values()) {
    if (!restaurantIds.has(d.restaurant_id)) {
      orphanDishCount++;
      invalidRecords.push({ kind: "dish", ref: d.id, reasons: [`Unknown restaurant_id ${d.restaurant_id}`] });
      continue;
    }
    const allergens = d.allergens === null || d.allergens === undefined ? [] : normalizeAllergens(d.allergens);
    const allergyInfoUnknown = d.allergens === null || d.allergens === undefined;
    if (allergyInfoUnknown) unknownCount++;
    else if (allergens.length === 0) noListedCount++;
    await db.insert(dishes).values({
      sourceId: d.id, restaurantId: d.restaurant_id, name: d.name, vegType: d.veg_type,
      jainFriendly: d.jain_friendly, spiceLevel: d.spice_level, allergens,
      allergyInfoUnknown,
      pricePaise: d.price * 100, prepMinutes: d.prep_minutes, rating: String(d.rating),
    }).onConflictDoUpdate({
      target: dishes.sourceId,
      set: {
        restaurantId: d.restaurant_id, name: d.name, vegType: d.veg_type, jainFriendly: d.jain_friendly,
        spiceLevel: d.spice_level, allergens, allergyInfoUnknown,
        pricePaise: d.price * 100, prepMinutes: d.prep_minutes, rating: String(d.rating), updatedAt: new Date(),
      },
    });
    await db.delete(dishAllergens).where(eq(dishAllergens.dishId, d.id));
    if (allergens.length > 0) {
      await db.insert(dishAllergens).values(allergens.map((allergen) => ({ dishId: d.id, allergen })));
    }
    importedDishes++;
  }

  const dishRows = await db.select({ id: dishes.sourceId, restaurantId: dishes.restaurantId }).from(dishes);
  const restaurantRowIds = new Set((await db.select({ id: restaurants.sourceId }).from(restaurants)).map((r) => r.id));
  const integrityOk = dishRows.every((d) => restaurantRowIds.has(d.restaurantId));

  return {
    sourceRestaurantCount: input.restaurants.length,
    importedRestaurantCount: importedRestaurants,
    sourceDishCount: input.dishes.length,
    importedDishCount: importedDishes,
    duplicateRestaurantCount: duplicates(validRestaurants.map((r) => r.id)),
    duplicateDishCount: duplicates(validDishesRaw.map((d) => d.id)),
    invalidRestaurantCount: invalidRecords.filter((r) => r.kind === "restaurant").length,
    invalidDishCount: invalidRecords.filter((r) => r.kind === "dish").length - orphanDishCount,
    orphanDishCount,
    dishesWithUnknownAllergyInfo: unknownCount,
    dishesWithNoListedAllergens: noListedCount,
    relationshipIntegrityOk: integrityOk,
    invalidRecords,
  };
}
