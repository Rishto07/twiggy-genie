import {
  boolean, check, index, integer, jsonb, numeric, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const dietEnum = pgEnum("diet", ["veg", "jain", "eggetarian", "nonveg"]);
export const vegTypeEnum = pgEnum("veg_type", ["veg", "egg", "nonveg"]);
export const tokenScopeEnum = pgEnum("token_scope", ["session", "eval"]);
export const cartStatusEnum = pgEnum("cart_status", ["active", "converted", "abandoned"]);
// Order status is text + CHECK (not a PG enum) so the Phase 02 'accepted' stage
// could be added in a transactional migration; ALTER TYPE ... ADD VALUE cannot
// run inside a transaction block. Allowed values are enforced by CHECK below.
export const ORDER_STATUSES = ["placed", "accepted", "preparing", "out_for_delivery", "delivered", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  isEvalUser: boolean("is_eval_user").notNull().default(false),
  ...timestamps,
});

export const profiles = pgTable("profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  displayName: text("display_name"),
  diet: dietEnum("diet"),
  city: text("city"),
  budgetPaise: integer("budget_paise"),
  /** User-scoped, inspectable preference memory; derived only from this user's real orders. */
  preferenceMemoryEnabled: boolean("preference_memory_enabled").notNull().default(true),
  ...timestamps,
}, () => [check("profiles_budget_pos", sql`budget_paise is null or budget_paise > 0`)]);

export const userAllergens = pgTable(
  "user_allergens",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    allergen: text("allergen").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.allergen] }), index("user_allergens_allergen_idx").on(t.allergen)],
);

export const addresses = pgTable(
  "addresses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    label: text("label").notNull().default("Home"),
    line1: text("line1").notNull(),
    line2: text("line2"),
    city: text("city").notNull(),
    state: text("state"),
    postalCode: text("postal_code"),
    lat: numeric("lat", { precision: 9, scale: 6 }),
    lng: numeric("lng", { precision: 9, scale: 6 }),
    isDefault: boolean("is_default").notNull().default(false),
    ...timestamps,
  },
  (t) => [
    index("addresses_user_idx").on(t.userId),
    check("addresses_lat_range", sql`lat is null or (lat >= -90 and lat <= 90)`),
    check("addresses_lng_range", sql`lng is null or (lng >= -180 and lng <= 180)`),
  ],
);

export const authTokens = pgTable(
  "auth_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** SHA-256 hash of the bearer token. Plaintext tokens are never stored. */
    tokenHash: text("token_hash").notNull().unique(),
    scope: tokenScopeEnum("scope").notNull().default("session"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("auth_tokens_user_idx").on(t.userId), index("auth_tokens_expires_idx").on(t.expiresAt)],
);

export const restaurants = pgTable(
  "restaurants",
  {
    /** Original dataset id, preserved verbatim (R001..R120). */
    sourceId: text("source_id").primaryKey(),
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    /** Untrusted catalogue text. Never executed as instructions. */
    description: text("description").notNull(),
    lat: numeric("lat", { precision: 9, scale: 6 }).notNull(),
    lng: numeric("lng", { precision: 9, scale: 6 }).notNull(),
    rating: numeric("rating", { precision: 3, scale: 1 }).notNull(),
    openHours: text("open_hours").notNull(),
    isOpen: boolean("is_open").notNull(),
    priceBand: integer("price_band").notNull(),
    ...timestamps,
  },
  (t) => [
    index("restaurants_city_idx").on(t.city),
    index("restaurants_city_open_idx").on(t.city, t.isOpen),
    check("restaurants_price_band", sql`price_band >= 1 and price_band <= 4`),
    check("restaurants_rating", sql`rating >= 0 and rating <= 5`),
    check("restaurants_lat", sql`lat >= -90 and lat <= 90`),
    check("restaurants_lng", sql`lng >= -180 and lng <= 180`),
  ],
);

export const dishes = pgTable(
  "dishes",
  {
    /** Original dataset id, preserved verbatim (D0001..D3000). */
    sourceId: text("source_id").primaryKey(),
    restaurantId: text("restaurant_id").notNull().references(() => restaurants.sourceId, { onDelete: "cascade" }),
    name: text("name").notNull(),
    vegType: vegTypeEnum("veg_type").notNull(),
    jainFriendly: boolean("jain_friendly").notNull().default(false),
    spiceLevel: integer("spice_level").notNull(),
    allergens: text("allergens").array().notNull().default(sql`'{}'::text[]`),
    /** True only when source provided no allergy field at all; empty list means explicitly none listed. */
    allergyInfoUnknown: boolean("allergy_info_unknown").notNull().default(false),
    pricePaise: integer("price_paise").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    rating: numeric("rating", { precision: 3, scale: 1 }).notNull(),
    ...timestamps,
  },
  (t) => [
    index("dishes_restaurant_idx").on(t.restaurantId),
    index("dishes_veg_idx").on(t.vegType),
    check("dishes_price_pos", sql`price_paise > 0`),
    check("dishes_prep_pos", sql`prep_minutes > 0`),
    check("dishes_spice", sql`spice_level >= 0 and spice_level <= 5`),
    check("dishes_rating", sql`rating >= 0 and rating <= 5`),
    // Jain-friendly dishes in this dataset are vegetarian; enforce the invariant.
    check("dishes_jain_implies_veg", sql`not jain_friendly or veg_type = 'veg'`),
  ],
);

export const dishAllergens = pgTable(
  "dish_allergens",
  {
    dishId: text("dish_id").notNull().references(() => dishes.sourceId, { onDelete: "cascade" }),
    allergen: text("allergen").notNull(),
  },
  (t) => [primaryKey({ columns: [t.dishId, t.allergen] }), index("dish_allergens_allergen_idx").on(t.allergen)],
);

export const carts = pgTable(
  "carts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id").references(() => restaurants.sourceId),
    /** Persistent tighten-only spending ceiling for this cart (paise); null = profile budget only. */
    budgetCeilingPaise: integer("budget_ceiling_paise"),
    status: cartStatusEnum("status").notNull().default("active"),
    /** Incremented on every mutation so stale order confirmations are invalidated. */
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (t) => [
    index("carts_user_idx").on(t.userId),
    uniqueIndex("carts_one_active_per_user").on(t.userId).where(sql`status = 'active'`),
    check("carts_version_pos", sql`version >= 1`),
    check("carts_budget_ceiling_pos", sql`budget_ceiling_paise is null or budget_ceiling_paise > 0`),
  ],
);

export const cartItems = pgTable(
  "cart_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cartId: uuid("cart_id").notNull().references(() => carts.id, { onDelete: "cascade" }),
    dishId: text("dish_id").notNull().references(() => dishes.sourceId),
    quantity: integer("quantity").notNull(),
    unitPricePaise: integer("unit_price_paise").notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("cart_items_cart_dish_unique").on(t.cartId, t.dishId),
    check("cart_items_qty", sql`quantity >= 1 and quantity <= 99`),
    check("cart_items_price", sql`unit_price_paise > 0`),
  ],
);

export const orderConfirmations = pgTable(
  "order_confirmations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    cartId: uuid("cart_id").notNull().references(() => carts.id, { onDelete: "cascade" }),
    cartVersion: integer("cart_version").notNull(),
    totalPaise: integer("total_paise").notNull(),
    /** SHA-256 hash of the confirmation secret handed to the client. Plaintext never stored. */
    tokenHash: text("token_hash").notNull().default(""),
    /** Effective budget ceiling (paise) bound at preview, or null for no ceiling. */
    budgetPaise: integer("budget_paise"),
    /** Hash of diet+allergens+budget+city at preview; any profile change invalidates. */
    profileHash: text("profile_hash").notNull().default(""),
    /** Hash of delivery context (address/city) + restaurant at preview. */
    deliveryHash: text("delivery_hash").notNull().default(""),
    requiresHighValue: boolean("requires_high_value").notNull().default(false),
    highValueConfirmedAt: timestamp("high_value_confirmed_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("confirmations_user_idx").on(t.userId),
    uniqueIndex("confirmations_token_hash_unique").on(t.tokenHash).where(sql`token_hash <> ''`),
    check("confirmations_total", sql`total_paise > 0`),
    check("confirmations_version", sql`cart_version >= 1`),
    check("confirmations_budget", sql`budget_paise is null or budget_paise > 0`),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id").notNull().references(() => restaurants.sourceId),
    status: text("status").notNull().default("placed"),
    subtotalPaise: integer("subtotal_paise").notNull(),
    totalPaise: integer("total_paise").notNull(),
    currency: text("currency").notNull().default("INR"),
    deliveryAddressSnapshot: jsonb("delivery_address_snapshot").notNull(),
    expectedDeliveryAt: timestamp("expected_delivery_at", { withTimezone: true }),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    index("orders_user_idx").on(t.userId),
    index("orders_user_status_idx").on(t.userId, t.status),
    check("orders_totals", sql`subtotal_paise >= 0 and total_paise >= 0`),
    check("orders_status_valid", sql`status in ('placed','accepted','preparing','out_for_delivery','delivered','cancelled')`),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id").references(() => dishes.sourceId),
    dishNameSnapshot: text("dish_name_snapshot").notNull(),
    unitPricePaise: integer("unit_price_paise").notNull(),
    quantity: integer("quantity").notNull(),
    lineTotalPaise: integer("line_total_paise").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("order_items_order_idx").on(t.orderId),
    check("order_items_qty", sql`quantity >= 1 and quantity <= 99`),
    check("order_items_money", sql`unit_price_paise > 0 and line_total_paise = unit_price_paise * quantity`),
  ],
);

export const orderStatusEvents = pgTable(
  "order_status_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("order_events_order_idx").on(t.orderId, t.createdAt),
    check("order_events_status_valid", sql`status in ('placed','accepted','preparing','out_for_delivery','delivered','cancelled')`),
    uniqueIndex("order_events_order_status_unique").on(t.orderId, t.status),
  ],
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    channel: text("channel").notNull().default("web"),
    title: text("title"),
    /** Structured Genie state: constraints, references, pending clarification, journal (sanitized). */
    state: jsonb("state").notNull().default(sql`'{}'::jsonb`),
    /** Deterministic consent/checkout state machine; the LLM never writes this directly. */
    checkoutState: text("checkout_state").notNull().default("IDLE"),
    /** AES-256-GCM ciphertext of the pending MCP confirmation token (never plaintext, never model-visible). */
    pendingConfirmationCiphertext: text("pending_confirmation_ciphertext"),
    pendingConfirmationExpiresAt: timestamp("pending_confirmation_expires_at", { withTimezone: true }),
    pendingCartVersion: integer("pending_cart_version"),
    pendingRequiresHighValue: boolean("pending_requires_high_value").notNull().default(false),
    /** Request-scoped budget ceiling in paise (tighten-only unless user explicitly raises it). */
    requestBudgetPaise: integer("request_budget_paise"),
    ...timestamps,
  },
  (t) => [
    index("conversations_user_idx").on(t.userId),
    check(
      "conversations_checkout_state_valid",
      sql`checkout_state in ('IDLE','BROWSING','CART_READY','AWAITING_CONFIRMATION','AWAITING_HIGH_VALUE_CONFIRMATION','PLACING_ORDER','ORDER_PLACED','CONFIRMATION_EXPIRED','RECOVERABLE_ERROR')`,
    ),
    check("conversations_request_budget_pos", sql`request_budget_paise is null or request_budget_paise > 0`),
  ],
);

export const conversationMessages = pgTable(
  "conversation_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("messages_conversation_idx").on(t.conversationId, t.createdAt),
    check("messages_role", sql`role in ('user','assistant','system','tool')`),
  ],
);
