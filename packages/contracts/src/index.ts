import { z } from "zod";

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];
export const dietSchema = z.enum(DIETS);

/** Allergens present in the official dataset, plus common aliases seen in briefs/intents. */
export const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  dairy: "dairy",
  milk: "dairy",
  gluten: "gluten",
  wheat: "gluten",
  soy: "soy",
  soya: "soy",
  egg: "egg",
  eggs: "egg",
  tree_nut: "tree_nut",
  tree_nuts: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  nut: "tree_nut",
  nuts: "tree_nut",
  shellfish: "shellfish",
  sesame: "sesame",
  fish: "fish",
  mustard: "mustard",
  celery: "celery",
};

export function normalizeAllergen(raw: string): string | null {
  const key = raw.trim().toLowerCase();
  if (!key || key.length > 40 || !/^[a-z][a-z _-]*$/.test(key)) return null;
  return ALLERGEN_ALIASES[key] ?? (key.replace(/[\s-]+/g, "_").replace(/s$/, "") as string);
}

export function normalizeAllergens(input: readonly string[]): string[] {
  const out: string[] = [];
  for (const item of input) {
    const n = normalizeAllergen(item);
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

export const allergensSchema = z
  .array(z.string().trim().min(1).max(40).regex(/^[a-zA-Z][a-zA-Z _-]*$/, "Invalid allergen"))
  .max(20)
  .transform((items) => {
    const normalized = normalizeAllergens(items);
    if (normalized.length !== new Set(items.map((i) => i.trim().toLowerCase())).size && normalized.length === 0) {
      throw new Error("Invalid allergen");
    }
    return normalized;
  });

export const emailSchema = z.string().trim().toLowerCase().email().max(254);
export const passwordSchema = z.string().min(8).max(128);
export const citySchema = z.string().trim().min(2).max(80).regex(/^[\p{L}][\p{L} .'-]*$/u, "Invalid city");

export const registerSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    displayName: z.string().trim().min(1).max(80).optional(),
    diet: dietSchema.optional(),
    city: citySchema.optional(),
    budget: z.number().int().positive().max(1_000_000).optional(),
    allergens: allergensSchema.optional(),
  })
  .strict();

export const loginSchema = z.object({ email: emailSchema, password: passwordSchema }).strict();

export const profileUpdateSchema = z
  .object({
    displayName: z.string().trim().min(1).max(80).optional(),
    diet: dietSchema.optional(),
    city: citySchema.optional(),
    budget: z.number().int().positive().max(1_000_000).nullable().optional(),
    allergens: allergensSchema.optional(),
    preferenceMemoryEnabled: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "No fields to update");

/** Exact competition evaluation contract: POST /api/eval/token */
export const evalTokenSchema = z
  .object({
    diet: dietSchema,
    allergens: allergensSchema,
    city: citySchema,
    budget: z.number().int().positive().max(1_000_000),
  })
  .strict();

export const addressSchema = z
  .object({
    label: z.string().trim().min(1).max(40).default("Home"),
    line1: z.string().trim().min(3).max(200),
    line2: z.string().trim().max(200).optional(),
    city: citySchema,
    state: z.string().trim().min(2).max(80).optional(),
    postalCode: z.string().trim().max(12).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    isDefault: z.boolean().optional(),
  })
  .strict();

/* ---- Commerce (Phase 02) — shared by REST now and MCP in Phase 03 ---- */

export const searchQuerySchema = z
  .object({
    city: citySchema.optional(),
    cuisine: z.string().trim().min(1).max(60).optional(),
    q: z.string().trim().min(1).max(120).optional(),
    diet: dietSchema.optional(),
    allergens: z.string().trim().max(400).optional(),
    minPriceRupees: z.coerce.number().int().positive().max(1_000_000).optional(),
    maxPriceRupees: z.coerce.number().int().positive().max(1_000_000).optional(),
    minRating: z.coerce.number().min(0).max(5).optional(),
    spiceMax: z.coerce.number().int().min(0).max(5).optional(),
    maxEtaMinutes: z.coerce.number().int().positive().max(600).optional(),
    includeUnavailable: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
    sort: z.enum(["rating", "eta", "priceAsc", "priceDesc", "atlas"]).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict()
  .refine(
    (v) => v.minPriceRupees === undefined || v.maxPriceRupees === undefined || v.minPriceRupees <= v.maxPriceRupees,
    "minPriceRupees must be <= maxPriceRupees",
  );

export const addCartItemSchema = z
  .object({
    dishId: z.string().regex(/^D\d+$/, "Invalid dish id"),
    quantity: z.number().int().min(1).max(99).default(1),
    // Optional stricter ceiling in rupees; persisted on the cart (tighten-only).
    budget: z.number().int().positive().max(1_000_000).optional(),
  })
  .strict();

export const setQuantitySchema = z
  .object({
    quantity: z.number().int().min(0).max(99),
    budget: z.number().int().positive().max(1_000_000).optional(),
  })
  .strict();

export const previewOrderSchema = z
  .object({
    // Optional stricter request ceiling in whole rupees. It can only tighten,
    // never raise, the profile budget (see SafetyPolicyService).
    budget: z.number().int().positive().max(1_000_000).optional(),
  })
  .strict()
  .default({});

export const confirmationTokenSchema = z.object({ confirmationToken: z.string().min(20).max(200) }).strict();

export const placeOrderSchema = confirmationTokenSchema;
export const highValueConfirmSchema = confirmationTokenSchema;

export const cancelOrderSchema = z.object({ reason: z.string().trim().max(200).optional() }).strict().default({});

export type SearchQuery = z.infer<typeof searchQuerySchema>;
export type PreviewOrderInput = z.infer<typeof previewOrderSchema>;

export type RegisterInput = z.infer<typeof registerSchema>;
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;
export type EvalTokenInput = z.infer<typeof evalTokenSchema>;
export type AddressInput = z.infer<typeof addressSchema>;
