import { allergenConflict, isDietCompatible, type DishSafetyFacts } from "@tg/domain";
import type { UserContext } from "./context.js";
import { unprocessable } from "./errors.js";

export type DishRow = {
  sourceId: string;
  restaurantId: string;
  name: string;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  allergyInfoUnknown: boolean;
  pricePaise: number;
  prepMinutes: number;
  rating: string;
};

export interface DishCompatibility {
  dietCompatible: boolean;
  allergenSafe: boolean;
  suitable: boolean;
  reasons: { code: string; message: string }[];
}

export function dishFacts(dish: DishRow): DishSafetyFacts {
  return { vegType: dish.vegType, jainFriendly: dish.jainFriendly, allergens: dish.allergens, allergyInfoUnknown: dish.allergyInfoUnknown };
}

export function evaluateDish(
  ctx: UserContext,
  dish: DishRow,
  extraAllergens: readonly string[] = [],
  effectiveDiet: UserContext["diet"] = ctx.diet,
): DishCompatibility {
  const reasons: DishCompatibility["reasons"] = [];
  const facts = dishFacts(dish);
  const dietCompatible = effectiveDiet === null ? true : isDietCompatible(effectiveDiet, facts);
  if (!dietCompatible) {
    reasons.push({ code: "DIET_RESTRICTION", message: `Dish is incompatible with ${effectiveDiet} diet` });
  }
  const allUserAllergens = [...ctx.allergens, ...extraAllergens];
  const conflicts = allergenConflict(allUserAllergens, facts);
  let allergenSafe = true;
  if (conflicts.length > 0) {
    allergenSafe = false;
    reasons.push({ code: "ALLERGEN_RESTRICTION", message: `Contains allergen(s): ${conflicts.join(", ")}` });
  } else if (allUserAllergens.length > 0 && dish.allergyInfoUnknown) {
    allergenSafe = false;
    reasons.push({ code: "UNKNOWN_ALLERGEN_METADATA", message: "Allergen information is unknown for this dish" });
  }
  return { dietCompatible, allergenSafe, suitable: dietCompatible && allergenSafe, reasons };
}

/** Throws a coded CommerceError if the dish is unsafe for this user. */
export function assertDishSafe(ctx: UserContext, dish: DishRow): void {
  const compat = evaluateDish(ctx, dish);
  if (compat.suitable) return;
  const first = compat.reasons[0] ?? { code: "DISH_UNSUITABLE", message: "Dish is unsuitable" };
  throw unprocessable(first.code, first.message, { dishId: dish.sourceId });
}

export function dishView(dish: DishRow, ctx: UserContext, extraAllergens: readonly string[] = []) {
  const compat = evaluateDish(ctx, dish, extraAllergens);
  return {
    id: dish.sourceId,
    restaurantId: dish.restaurantId,
    name: dish.name,
    pricePaise: dish.pricePaise,
    price: dish.pricePaise / 100,
    vegType: dish.vegType,
    jainFriendly: dish.jainFriendly,
    spiceLevel: dish.spiceLevel,
    allergens: dish.allergens,
    allergyInfoUnknown: dish.allergyInfoUnknown,
    prepMinutes: dish.prepMinutes,
    rating: Number(dish.rating),
    dietCompatible: compat.dietCompatible,
    allergenSafe: compat.allergenSafe,
    suitable: compat.suitable,
    ...(compat.suitable ? {} : { rejectionReasons: compat.reasons }),
  };
}
