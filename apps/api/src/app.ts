import { randomUUID } from "node:crypto";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  addressSchema, allergensSchema, citySchema, dietSchema, evalTokenSchema, loginSchema,
  profileUpdateSchema, registerSchema,
} from "@tg/contracts";
import { addresses, authTokens, orders, profiles, restaurants, userAllergens, users, type Db } from "@tg/database";
import { hashPassword, hashToken, issueToken, verifyPassword } from "./auth.js";
import { assertCookieCsrf, clearSessionCookie, resolveIdentity, setSessionCookie } from "./auth-context.js";
import { CommerceError } from "./commerce/errors.js";
import { databaseStatus } from "./bootstrap.js";
import { registerCommerceRoutes } from "./commerce/routes.js";
import { registerMcpRoute } from "./mcp/routes.js";
import { registerGenieRoutes } from "./genie/routes.js";
import type { LlmProvider } from "./genie/provider.js";

declare module "fastify" {
  interface FastifyRequest {
    userId?: string;
  }
}

class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

async function getProfileView(db: Db, userId: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) return null;
  const [profile] = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
  const allergenRows = await db.select({ allergen: userAllergens.allergen }).from(userAllergens).where(eq(userAllergens.userId, userId));
  return {
    user: { id: user.id, email: user.email, isEvalUser: user.isEvalUser },
    preferenceMemoryEnabled: profile?.preferenceMemoryEnabled ?? true,
    profile: profile
      ? {
          displayName: profile.displayName,
          diet: profile.diet,
          city: profile.city,
          budgetPaise: profile.budgetPaise,
          budget: profile.budgetPaise === null ? null : profile.budgetPaise / 100,
          allergens: allergenRows.map((r) => r.allergen),
        }
      : null,
  };
}

async function saveProfile(
  db: Db, userId: string,
  values: { displayName?: string | null; diet?: "veg" | "jain" | "eggetarian" | "nonveg" | null; city?: string | null; budgetPaise?: number | null; allergens?: string[] },
) {
  await db.transaction(async (tx) => {
    const existing = await tx.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
    if (existing.length === 0) {
      await tx.insert(profiles).values({ userId, displayName: values.displayName ?? null, diet: values.diet ?? null, city: values.city ?? null, budgetPaise: values.budgetPaise ?? null });
    } else {
      const patch: Partial<typeof profiles.$inferInsert> = { updatedAt: new Date() };
      if (values.displayName !== undefined) patch.displayName = values.displayName;
      if (values.diet !== undefined) patch.diet = values.diet;
      if (values.city !== undefined) patch.city = values.city;
      if (values.budgetPaise !== undefined) patch.budgetPaise = values.budgetPaise;
      await tx.update(profiles).set(patch).where(eq(profiles.userId, userId));
    }
    if (values.allergens !== undefined) {
      await tx.delete(userAllergens).where(eq(userAllergens.userId, userId));
      if (values.allergens.length > 0) {
        await tx.insert(userAllergens).values(values.allergens.map((allergen) => ({ userId, allergen })));
      }
    }
  });
}

export interface BuildAppOptions {
  /** Test-only deterministic provider injection; production resolves from env per turn. */
  llmProvider?: LlmProvider | null;
  mcpBaseUrl?: string;
}

export async function buildApp(db: Db, opts: BuildAppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: process.env.NODE_ENV === "test" ? false : { level: process.env.LOG_LEVEL ?? "warn" },
  });
  const allowedOrigins = (process.env.CORS_ORIGINS ?? "http://127.0.0.1:3000,http://localhost:3000")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  await app.register(cors, {
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) cb(null, true);
      else cb(new Error("Origin not allowed"), false);
    },
  });
  // Authenticated responses must never be stored by intermediaries/browsers.
  app.addHook("onSend", async (req, reply, payload) => {
    if (req.headers.authorization) reply.header("cache-control", "no-store");
    return payload;
  });
  await app.register(rateLimit, { max: 600, timeWindow: "1 minute" });

  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof z.ZodError) {
      return reply.status(400).send({ error: { code: "VALIDATION_ERROR", message: "Invalid request data", details: error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) } });
    }
    if (error instanceof HttpError) {
      return reply.status(error.status).send({ error: { code: error.code, message: error.message } });
    }
    if (error instanceof CommerceError) {
      return reply.status(error.status).send({ error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) } });
    }
    const err = error as { statusCode?: number; message?: string };
    if (err.statusCode && err.statusCode < 500) {
      return reply.status(err.statusCode).send({ error: { code: "REQUEST_ERROR", message: err.message ?? "Request failed" } });
    }
    app.log.error(error);
    return reply.status(500).send({ error: { code: "INTERNAL_ERROR", message: "Internal server error" } });
  });

  async function requireAuth(req: FastifyRequest): Promise<string> {
    const identity = await resolveIdentity(db, req);
    if (!identity) throw new HttpError(401, "UNAUTHORIZED", "Authentication required");
    assertCookieCsrf(req, identity.via);
    req.userId = identity.userId;
    return identity.userId;
  }

  app.get("/api/health", async (_req, reply) => {
    // Four distinguishable states: process alive (any response), db reachable,
    // db initialised (official dataset present), application ready (both).
    const status = await databaseStatus(db);
    const timestamp = new Date().toISOString();
    if (status.db === "down") {
      return reply.status(503).send({ status: "degraded", db: "down", initialized: false, ready: false, timestamp });
    }
    if (!status.initialized) {
      return reply
        .status(503)
        .send({ status: "initializing", db: "up", initialized: false, ready: false, restaurants: 0, dishes: 0, timestamp });
    }
    return {
      status: "ok",
      db: "up",
      initialized: true,
      ready: true,
      restaurants: status.restaurants,
      dishes: status.dishes,
      timestamp,
    };
  });

  app.post("/api/auth/register", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = registerSchema.parse(req.body);
    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, body.email)).limit(1);
    if (existing.length > 0) throw new HttpError(409, "EMAIL_TAKEN", "An account with this email already exists");
    const passwordHash = await hashPassword(body.password);
    const [user] = await db.insert(users).values({ email: body.email, passwordHash }).returning({ id: users.id, email: users.email });
    if (!user) throw new HttpError(500, "INTERNAL_ERROR", "Registration failed");
    await saveProfile(db, user.id, {
      displayName: body.displayName ?? null,
      diet: body.diet ?? null,
      city: body.city ?? null,
      budgetPaise: body.budget !== undefined ? body.budget * 100 : null,
      allergens: body.allergens ?? [],
    });
    const token = await issueToken(db, user.id, "session", SESSION_TTL_MS);
    setSessionCookie(reply, token);
    return reply.status(201).send({ token, user: { id: user.id, email: user.email } });
  });

  app.post("/api/auth/login", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = loginSchema.parse(req.body);
    const [user] = await db.select().from(users).where(eq(users.email, body.email)).limit(1);
    if (!user || !(await verifyPassword(user.passwordHash, body.password))) {
      throw new HttpError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }
    const token = await issueToken(db, user.id, "session", SESSION_TTL_MS);
    setSessionCookie(reply, token);
    return reply.send({ token, user: { id: user.id, email: user.email } });
  });

  app.post("/api/auth/logout", async (req, reply) => {
    const identity = await resolveIdentity(db, req);
    if (!identity) throw new HttpError(401, "UNAUTHORIZED", "Authentication required");
    assertCookieCsrf(req, identity.via);
    req.userId = identity.userId;
    const token = identity.rawToken ?? "";
    if (token) {
      await db.update(authTokens).set({ revokedAt: new Date() })
        .where(and(eq(authTokens.tokenHash, hashToken(token)), eq(authTokens.userId, identity.userId)));
    }
    clearSessionCookie(reply);
    return reply.send({ ok: true });
  });

  app.get("/api/auth/me", async (req) => {
    const userId = await requireAuth(req);
    const view = await getProfileView(db, userId);
    if (!view) throw new HttpError(404, "NOT_FOUND", "User not found");
    return view;
  });

  app.get("/api/profile", async (req) => {
    const userId = await requireAuth(req);
    const view = await getProfileView(db, userId);
    if (!view) throw new HttpError(404, "NOT_FOUND", "User not found");
    return view.profile ?? { displayName: null, diet: null, city: null, budgetPaise: null, budget: null, allergens: [] };
  });

  const updateProfile = async (req: FastifyRequest) => {
    const userId = await requireAuth(req);
    const body = profileUpdateSchema.parse(req.body);
    if (body.preferenceMemoryEnabled !== undefined) {
      await db.update(profiles).set({ preferenceMemoryEnabled: body.preferenceMemoryEnabled, updatedAt: new Date() })
        .where(eq(profiles.userId, userId));
    }
    await saveProfile(db, userId, {
      displayName: body.displayName,
      diet: body.diet,
      city: body.city,
      budgetPaise: body.budget === undefined ? undefined : body.budget === null ? null : body.budget * 100,
      allergens: body.allergens,
    });
    return getProfileView(db, userId);
  };
  app.patch("/api/profile", updateProfile);
  app.put("/api/profile", updateProfile);

  /** Inspectable preference memory derived only from this user's own past orders. */
  app.get("/api/preferences/derived", async (req) => {
    const userId = await requireAuth(req);
    const [profile] = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
    const history = await db
      .select({ id: orders.id, restaurantId: orders.restaurantId, totalPaise: orders.totalPaise, placedAt: orders.placedAt, status: orders.status })
      .from(orders)
      .where(and(eq(orders.userId, userId), sql`${orders.status} <> 'cancelled'`))
      .orderBy(sql`${orders.placedAt} desc`)
      .limit(20);
    const cuisines: Record<string, number> = {};
    for (const order of history) {
      const [restaurant] = await db.select({ cuisine: restaurants.cuisine }).from(restaurants).where(eq(restaurants.sourceId, order.restaurantId)).limit(1);
      if (restaurant) cuisines[restaurant.cuisine] = (cuisines[restaurant.cuisine] ?? 0) + 1;
    }
    return {
      enabled: profile?.preferenceMemoryEnabled ?? true,
      source: "own order history only",
      totalOrdersConsidered: history.length,
      favouriteCuisines: Object.entries(cuisines).sort((a, b) => b[1] - a[1]).map(([cuisine, count]) => ({ cuisine, count })),
      recentOrders: history.slice(0, 5),
    };
  });

  app.delete("/api/preferences/memory", async (req) => {
    const userId = await requireAuth(req);
    await db.update(profiles).set({ preferenceMemoryEnabled: false, updatedAt: new Date() }).where(eq(profiles.userId, userId));
    return { ok: true, enabled: false };
  });

  app.get("/api/addresses", async (req) => {
    const userId = await requireAuth(req);
    const rows = await db.select().from(addresses).where(eq(addresses.userId, userId)).orderBy(addresses.createdAt);
    return { addresses: rows };
  });

  app.post("/api/addresses", async (req, reply) => {
    const userId = await requireAuth(req);
    const body = addressSchema.parse(req.body);
    const created = await db.transaction(async (tx) => {
      if (body.isDefault) {
        await tx.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, userId));
      }
      const [row] = await tx.insert(addresses).values({
        userId, label: body.label, line1: body.line1, line2: body.line2 ?? null, city: body.city,
        state: body.state ?? null, postalCode: body.postalCode ?? null,
        lat: body.lat !== undefined ? String(body.lat) : null,
        lng: body.lng !== undefined ? String(body.lng) : null,
        isDefault: body.isDefault ?? false,
      }).returning();
      return row;
    });
    return reply.status(201).send({ address: created });
  });

  app.delete("/api/addresses/:id", async (req, reply) => {
    const userId = await requireAuth(req);
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const rows = await db.select({ id: addresses.id }).from(addresses)
      .where(and(eq(addresses.id, id), eq(addresses.userId, userId))).limit(1);
    if (rows.length === 0) throw new HttpError(404, "NOT_FOUND", "Address not found");
    await db.delete(addresses).where(eq(addresses.id, id));
    return reply.send({ ok: true });
  });

  // Exact competition contract. A fresh evaluation user + profile per request.
  app.post("/api/eval/token", { config: { rateLimit: { max: 300, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = evalTokenSchema.parse(req.body);
    const email = `eval-${randomUUID()}@eval.twiggy.local`;
    const passwordHash = await hashPassword(randomUUID() + randomUUID());
    const [user] = await db.insert(users).values({ email, passwordHash, isEvalUser: true }).returning({ id: users.id });
    if (!user) throw new HttpError(500, "INTERNAL_ERROR", "Could not create evaluation user");
    await saveProfile(db, user.id, {
      displayName: "Evaluation user",
      diet: body.diet,
      city: body.city,
      budgetPaise: body.budget * 100,
      allergens: body.allergens,
    });
    const token = await issueToken(db, user.id, "eval", SESSION_TTL_MS);
    return reply.status(201).send({ token });
  });

  // Re-exported schemas kept tree-shakable for future routes (profile enums validation)
  void allergensSchema; void citySchema; void dietSchema;

  registerCommerceRoutes(app, db);
  registerMcpRoute(app, db, allowedOrigins);
  registerGenieRoutes(app, db, { provider: opts.llmProvider, mcpBaseUrl: opts.mcpBaseUrl });
  return app;
}
