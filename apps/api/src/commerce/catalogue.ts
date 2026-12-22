import { asc, eq, inArray } from "drizzle-orm";
import { normalizeAllergens, estimateEta, stricterDiet, type LatLng } from "@tg/domain";
import type { SearchQuery } from "@tg/contracts";
import { dishes, restaurants, type Db } from "@tg/database";
import { getUserContext, type UserContext } from "./context.js";
import { notFound } from "./errors.js";
import { dishView, evaluateDish, type DishRow } from "./safety.js";
import { rankRestaurantResults } from "./atlas.js";

function latLng(row: { lat: string; lng: string }): LatLng {
  return { lat: Number(row.lat), lng: Number(row.lng) };
}

/** Structured restaurant facts only — catalogue free text (description) is never forwarded. */
export function restaurantView(row: typeof restaurants.$inferSelect, eta?: ReturnType<typeof estimateEta>) {
  return {
    id: row.sourceId,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    rating: Number(row.rating),
    priceBand: row.priceBand,
    openHours: row.openHours,
    isOpen: row.isOpen,
    available: row.isOpen,
    ...(eta ? { eta, etaMinutes: eta.etaMinutes } : {}),
  };
}

export async function searchRestaurants(db: Db, userId: string, query: SearchQuery) {
  const ctx = await getUserContext(db, userId);
  const effectiveDiet = stricterDiet(ctx.diet, query.diet ?? null);
  const extraAllergens = query.allergens
    ? normalizeAllergens(query.allergens.split(",").map((a) => a.trim()).filter(Boolean))
    : [];
  const city = query.city ?? ctx.city;

  let restaurantRows = await db.select().from(restaurants);
  if (city) restaurantRows = restaurantRows.filter((r) => r.city.toLowerCase() === city.toLowerCase());
  if (query.cuisine) restaurantRows = restaurantRows.filter((r) => r.cuisine.toLowerCase() === query.cuisine!.toLowerCase());
  if (!query.includeUnavailable) restaurantRows = restaurantRows.filter((r) => r.isOpen);

  const restaurantIds = restaurantRows.map((r) => r.sourceId);
  const allDishes: DishRow[] =
    restaurantIds.length === 0
      ? []
      : await db.select().from(dishes).where(inArray(dishes.restaurantId, restaurantIds)).orderBy(asc(dishes.sourceId));

  const q = query.q?.toLowerCase();
  const matchedByRestaurant = new Map<string, DishRow[]>();
  for (const dish of allDishes) {
    if (query.minPriceRupees !== undefined && dish.pricePaise < query.minPriceRupees * 100) continue;
    if (query.maxPriceRupees !== undefined && dish.pricePaise > query.maxPriceRupees * 100) continue;
    if (query.minRating !== undefined && Number(dish.rating) < query.minRating) continue;
    if (query.spiceMax !== undefined && dish.spiceLevel > query.spiceMax) continue;
    if (q) {
      const restaurant = restaurantRows.find((r) => r.sourceId === dish.restaurantId);
      const inDish = dish.name.toLowerCase().includes(q);
      const inRestaurant = (restaurant?.name ?? "").toLowerCase().includes(q) || (restaurant?.cuisine ?? "").toLowerCase().includes(q);
      if (!inDish && !inRestaurant) continue;
    }
    const compat = evaluateDish(ctx, dish, extraAllergens, effectiveDiet);
    if (!compat.suitable) continue;
    const list = matchedByRestaurant.get(dish.restaurantId) ?? [];
    list.push(dish);
    matchedByRestaurant.set(dish.restaurantId, list);
  }

  const results = restaurantRows
    .filter((r) => (matchedByRestaurant.get(r.sourceId) ?? []).length > 0)
    .map((r) => {
      const matched = matchedByRestaurant.get(r.sourceId) as DishRow[];
      const prep = Math.max(...matched.map((d) => d.prepMinutes));
      const eta = estimateEta({
        prepMinutes: prep,
        restaurant: latLng(r),
        userCoords: ctx.delivery.coords,
        userCity: ctx.city,
      });
      const minPrice = Math.min(...matched.map((d) => d.pricePaise));
      return { restaurant: r, matched, eta, minPrice };
    })
    .filter((x) => query.maxEtaMinutes === undefined || x.eta.etaMinutes <= query.maxEtaMinutes);

  const byId = (a: string, b: string) => a.localeCompare(b);
  let atlasMeta: Map<string, { score: number; why: string[] }> | null = null;
  switch (query.sort) {
    case "eta":
      results.sort((a, b) => a.eta.etaMinutes - b.eta.etaMinutes || byId(a.restaurant.sourceId, b.restaurant.sourceId));
      break;
    case "priceAsc":
      results.sort((a, b) => a.minPrice - b.minPrice || byId(a.restaurant.sourceId, b.restaurant.sourceId));
      break;
    case "priceDesc":
      results.sort((a, b) => b.minPrice - a.minPrice || byId(a.restaurant.sourceId, b.restaurant.sourceId));
      break;
    case "atlas": {
      // Transparent weighted ranking (see atlas.ts): stable, auditable, deterministic.
      const ranked = rankRestaurantResults(results);
      const position = new Map(ranked.map((x, i) => [x.restaurant.sourceId, i]));
      atlasMeta = new Map(ranked.map((x) => [x.restaurant.sourceId, { score: x.atlasScore, why: x.atlasWhy }]));
      results.sort(
        (a, b) => (position.get(a.restaurant.sourceId) ?? 0) - (position.get(b.restaurant.sourceId) ?? 0) || byId(a.restaurant.sourceId, b.restaurant.sourceId),
      );
      break;
    }
    default:
      results.sort(
        (a, b) =>
          Number(b.restaurant.rating) - Number(a.restaurant.rating) || byId(a.restaurant.sourceId, b.restaurant.sourceId),
      );
  }

  const total = results.length;
  const page = query.page;
  const limit = query.limit;
  const slice = results.slice((page - 1) * limit, page * limit);

  return {
    filters: {
      city: city ?? null,
      diet: effectiveDiet,
      allergens: [...ctx.allergens, ...extraAllergens],
      appliedProfileRestrictions: true,
    },
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    restaurants: slice.map((x) => ({
      ...restaurantView(x.restaurant, x.eta),
      ...(atlasMeta?.get(x.restaurant.sourceId)
        ? { atlas: atlasMeta.get(x.restaurant.sourceId) }
        : {}),
      dishes: x.matched.map((d) => dishView(d, ctx, extraAllergens)),
    })),
  };
}

export async function getMenu(db: Db, userId: string, restaurantSourceId: string) {
  const ctx: UserContext = await getUserContext(db, userId);
  const [restaurant] = await db.select().from(restaurants).where(eq(restaurants.sourceId, restaurantSourceId)).limit(1);
  if (!restaurant) throw notFound("RESTAURANT_NOT_FOUND", "Restaurant not found", { restaurantId: restaurantSourceId });
  const rows = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, restaurantSourceId))
    .orderBy(asc(dishes.sourceId));
  const eta =
    rows.length === 0
      ? estimateEta({ prepMinutes: 10, restaurant: latLng(restaurant), userCoords: ctx.delivery.coords, userCity: ctx.city })
      : estimateEta({
          prepMinutes: Math.max(...rows.map((d) => d.prepMinutes)),
          restaurant: latLng(restaurant),
          userCoords: ctx.delivery.coords,
          userCity: ctx.city,
        });
  return {
    restaurant: restaurantView(restaurant, eta),
    // Unsafe dishes are explicitly flagged incompatible; suitable=false must not be suggested.
    dishes: rows.map((d) => dishView(d, ctx)),
  };
}
