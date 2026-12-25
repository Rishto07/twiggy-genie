import {
  extractBudgetMention,
  extractMaxEtaMinutes,
  extractRequestAllergens,
  extractRequestDiet,
  extractSpiceMax,
  normalizeDigits,
  normalizeHinglish,
  type RequestConstraints,
} from "./policy.js";

export type IntentAction =
  | "discover"
  | "recommend"
  | "order"
  | "modify"
  | "remove"
  | "confirm"
  | "track"
  | "cancel"
  | "clarify";

export interface CompiledIntent {
  rawText: string;
  normalizedText: string;
  action: IntentAction;
  /** True when the user clearly wants a draft cart / preview prepared (never auto-places). */
  wantsDraftCart: boolean;
  quantity: number;
  groupSize: number | null;
  dishKeywords: string[];
  cuisine: string | null;
  restaurantName: string | null;
  spiceMin: number | null;
  spiceMax: number | null;
  budgetRupees: number | null;
  maxEtaMinutes: number | null;
  diet: RequestConstraints["diet"];
  avoidAllergens: string[];
  explicitSignals: string[];
  inferredSignals: string[];
}

const KNOWN_CUISINES = [
  "north indian",
  "south indian",
  "chinese",
  "biryani",
  "chaat",
  "street food",
  "italian",
  "continental",
  "healthy",
  "desserts",
  "dessert",
  "mughlai",
  "punjabi",
  "thai",
  "japanese",
  "fast food",
  "seafood",
  "bakery",
];

const DISH_STOPWORDS = new Set([
  "order", "get", "me", "want", "would", "like", "something", "some", "a", "an", "the", "for", "from",
  "with", "without", "no", "not", "under", "below", "within", "in", "minutes", "min", "arrives", "arrive",
  "deliver", "delivered", "spicy", "mild", "light", "heavy", "veg", "vegetarian", "jain", "egg", "eggetarian",
  "nonveg", "non", "food", "meal", "lunch", "dinner", "breakfast", "snack", "please", "now", "it", "this",
  "that", "two", "three", "four", "five", "one", "office", "my", "i", "am", "allergic", "to", "free",
  "whatever", "they", "recommend", "show", "find", "browse", "list", "restaurants", "menu", "under", "and",
  "or", "of", "at", "by", "peanuts", "peanut", "dairy", "gluten", "soy", "sesame", "shellfish", "fish",
]);

const WORD_NUMS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

function extractQuantityAndGroup(text: string): { quantity: number; groupSize: number | null; explicit: boolean } {
  const forGroup = /\bfor\s+(two|three|four|five|six|seven|eight|nine|ten|\d{1,2})\b/i.exec(text);
  const groupNum = forGroup?.[1] ? (WORD_NUMS[forGroup[1].toLowerCase()] ?? parseInt(forGroup[1], 10)) : null;

  const leadingQty = /\b(?:order|get me|want|add|buy)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?!minutes?\b|mins?\b|rs\.?\b|rupees?\b|inr\b)/i.exec(text);
  const qtyFromLead = leadingQty?.[1]
    ? (WORD_NUMS[leadingQty[1].toLowerCase()] ?? parseInt(leadingQty[1], 10))
    : null;

  if (qtyFromLead && Number.isFinite(qtyFromLead) && qtyFromLead >= 1 && qtyFromLead <= 99) {
    return { quantity: qtyFromLead, groupSize: groupNum, explicit: true };
  }
  if (groupNum && Number.isFinite(groupNum) && groupNum >= 1 && groupNum <= 99) {
    return { quantity: groupNum, groupSize: groupNum, explicit: true };
  }
  return { quantity: 1, groupSize: null, explicit: false };
}

function extractRestaurantName(rawText: string): string | null {
  const match = /\bfrom\s+([A-Z][A-Za-z0-9'& -]{2,40}?)(?:\s*[,.]|\s+(?:for|under|with|without|whatever|please|and)\b|$)/.exec(rawText);
  return match?.[1]?.trim() || null;
}

function extractCuisine(lower: string): string | null {
  for (const c of KNOWN_CUISINES) {
    if (lower.includes(c)) return c;
  }
  return null;
}

function extractDishKeywords(lower: string): string[] {
  const tokens = lower
    .replace(/₹\s*\d[\d,]*/g, " ")
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !DISH_STOPWORDS.has(w));
  return [...new Set(tokens)].slice(0, 4);
}

/**
 * Model-agnostic deterministic Intent Compiler.
 * Separates explicit user constraints from inferred ordering intent so any LLM
 * provider can power Genie without weakening safety or losing task completion.
 */
export function compileIntent(rawText: string): CompiledIntent {
  const ascii = normalizeDigits(rawText);
  const normalizedText = normalizeHinglish(ascii);
  const lower = normalizedText.toLowerCase();
  const explicitSignals: string[] = [];
  const inferredSignals: string[] = [];

  const budget = extractBudgetMention(rawText);
  const maxEtaMinutes = extractMaxEtaMinutes(rawText);
  const diet = extractRequestDiet(rawText);
  const avoidAllergens = extractRequestAllergens(rawText);
  const spiceMax = extractSpiceMax(rawText);
  const spiceMin = /\b(spicy|teekha|hot|fiery)\b/i.test(lower) && spiceMax === null ? 3 : null;
  const cuisine = extractCuisine(lower);
  const restaurantName = extractRestaurantName(rawText);
  const dishKeywords = extractDishKeywords(lower);
  const qtyInfo = extractQuantityAndGroup(normalizedText);

  if (budget) explicitSignals.push(`budget:${budget.rupees}`);
  if (maxEtaMinutes) explicitSignals.push(`eta:${maxEtaMinutes}`);
  if (diet) explicitSignals.push(`diet:${diet}`);
  if (avoidAllergens.length) explicitSignals.push(`avoid:${avoidAllergens.join(",")}`);
  if (spiceMax !== null) explicitSignals.push(`spiceMax:${spiceMax}`);
  if (spiceMin !== null) explicitSignals.push(`spiceMin:${spiceMin}`);
  if (cuisine) explicitSignals.push(`cuisine:${cuisine}`);
  if (restaurantName) explicitSignals.push(`restaurant:${restaurantName}`);
  if (qtyInfo.explicit) explicitSignals.push(`qty:${qtyInfo.quantity}`);

  const isDiscoverOnly =
    /\b(show me|browse|list|what restaurants|which restaurants|find restaurants|view menu|see menu|options for|recommend(?:ations)? only)\b/i.test(
      normalizedText,
    ) && !/\b(order|get me|i want|add to cart|buy|checkout|place)\b/i.test(normalizedText);

  const isTrack = /\b(where is my order|track( my)? order|order status|status of (my|the) order)\b/i.test(normalizedText);
  const isCancel = /\bcancel\b/i.test(normalizedText);
  const isRemove = /\b(remove|delete|drop)\b/i.test(normalizedText) && !isCancel;
  const isModify = /\b(swap|replace|change|make it|less spicy|more spicy|instead)\b/i.test(normalizedText);
  const isExplicitOrder = /\b(order|get me|i want|i'?d like|buy|checkout|place)\b/i.test(normalizedText);

  // Actionable food meal request (e.g. "a vegetarian dinner without dairy under 350", "jain food, gluten free")
  const hasFoodMealSignal =
    Boolean(cuisine) ||
    dishKeywords.length > 0 ||
    /\b(lunch|dinner|breakfast|snack|meal|food)\b/i.test(lower);
  const hasConstraintSignal = Boolean(budget || maxEtaMinutes || diet || avoidAllergens.length || spiceMin !== null || spiceMax !== null);

  let action: IntentAction = "recommend";
  let wantsDraftCart = false;

  if (isTrack) {
    action = "track";
  } else if (isCancel) {
    action = "cancel";
  } else if (isRemove) {
    action = "remove";
  } else if (isModify) {
    action = "modify";
  } else if (isDiscoverOnly) {
    action = "discover";
    inferredSignals.push("discovery_no_cart_mutation");
  } else if (isExplicitOrder) {
    action = "order";
    wantsDraftCart = true;
    explicitSignals.push("explicit_order_verb");
  } else if (hasFoodMealSignal && hasConstraintSignal) {
    action = "order";
    wantsDraftCart = true;
    inferredSignals.push("actionable_constrained_meal_request");
  } else if (hasFoodMealSignal) {
    action = "recommend";
    inferredSignals.push("general_food_request");
  } else {
    action = "clarify";
    inferredSignals.push("underspecified_request");
  }

  return {
    rawText,
    normalizedText,
    action,
    wantsDraftCart,
    quantity: qtyInfo.quantity,
    groupSize: qtyInfo.groupSize,
    dishKeywords,
    cuisine,
    restaurantName,
    spiceMin,
    spiceMax,
    budgetRupees: budget?.rupees ?? null,
    maxEtaMinutes,
    diet,
    avoidAllergens,
    explicitSignals,
    inferredSignals,
  };
}
