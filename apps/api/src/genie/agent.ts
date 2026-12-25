import { and, asc, desc, eq, sql } from "drizzle-orm";
import { conversations, conversationMessages, orderItems, orders, profiles, restaurants, type Db } from "@tg/database";
import { McpToolError, TwiggyMcpClient } from "../mcp/client.js";
import { createProviderFromEnv, LlmConfigError, LlmProviderError, type LlmMessage, type LlmProvider, type LlmUsage } from "./provider.js";
import {
  applyBudgetMention, classifyPendingReply, emptyRequestConstraints, emptyState, extractBudgetMention,
  hasDanglingReference, isVagueFoodRequest, mergeRequestConstraints, normalizeHinglish, stricterRequestDiet,
  SYSTEM_PROMPT,
  type CheckoutState, type GenieState, type ToolJournalEntry,
} from "./policy.js";
import { decryptSecret, encryptSecret } from "./crypto.js";
import { getUserContext } from "../commerce/context.js";
import { compileIntent } from "./compiler.js";
import { selectFeasibleCandidate, verifyTaskCompletion, type TerminalOutcome } from "./planner.js";

export type GenieEvent = { type: string; [key: string]: unknown };
export type Emit = (event: GenieEvent) => void | Promise<void>;

export interface AgentRunOptions {
  db: Db;
  userId: string;
  conversationId: string;
  rawToken: string;
  mcpBaseUrl: string;
  provider?: LlmProvider | null;
  signal?: AbortSignal;
}

type ConvRow = typeof conversations.$inferSelect;

const MAX_ITERATIONS = 8;
const MAX_TOOL_CALLS = 12;
const HIGH_VALUE_THRESHOLD_PAISE = 200000;

let cachedTools: { name: string; description?: string; inputSchema: unknown }[] | null = null;

async function loadConversation(db: Db, userId: string, id: string): Promise<ConvRow> {
  const [row] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
    .limit(1);
  if (!row) {
    const err = new Error("Conversation not found") as Error & { statusCode?: number; code?: string };
    err.statusCode = 404;
    err.code = "CONVERSATION_NOT_FOUND";
    throw err;
  }
  return row;
}

function parseState(row: ConvRow): GenieState {
  const raw = (row.state ?? {}) as Partial<GenieState>;
  return { ...emptyState(), ...raw, referencedDishIds: raw.referencedDishIds ?? [], lastToolJournal: raw.lastToolJournal ?? [] };
}

async function persistMessage(db: Db, conversationId: string, role: string, content: string) {
  await db.insert(conversationMessages).values({ conversationId, role, content });
}

async function updateConversation(
  db: Db,
  id: string,
  patch: Partial<Pick<ConvRow, "state" | "checkoutState" | "pendingConfirmationCiphertext" | "pendingConfirmationExpiresAt" | "pendingCartVersion" | "pendingRequiresHighValue" | "requestBudgetPaise">>,
) {
  await db.update(conversations).set({ ...patch, updatedAt: new Date() }).where(eq(conversations.id, id));
}

function clearPendingPatch(state: GenieState): Partial<ConvRow> {
  const next = { ...state };
  delete (next as Record<string, unknown>).pendingPreview;
  delete (next as Record<string, unknown>).pendingTotalPaise;
  return {
    state: next as GenieState,
    pendingConfirmationCiphertext: null,
    pendingConfirmationExpiresAt: null,
    pendingCartVersion: null,
    pendingRequiresHighValue: false,
  };
}

interface McpSession {
  client: TwiggyMcpClient;
}

async function makeSession(opts: AgentRunOptions): Promise<McpSession> {
  const client = new TwiggyMcpClient(opts.mcpBaseUrl, opts.rawToken);
  await client.connect();
  return { client };
}

async function discoverTools(session: McpSession): Promise<{ name: string; description?: string; inputSchema: unknown }[]> {
  if (cachedTools) return cachedTools;
  const { tools } = await session.client.listTools();
  cachedTools = tools
    .filter((t) => t.name !== "place_order") // placement is controller-only, never model-callable
    .map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));
  return cachedTools;
}

function toLlmTools(tools: { name: string; description?: string; inputSchema: unknown }[]) {
  return tools.map((t) => ({
    type: "function",
    function: { name: t.name, description: t.description ?? t.name, parameters: t.inputSchema },
  }));
}

function sanitizePreview(preview: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...preview };
  delete rest.confirmationToken;
  return { ...rest, confirmationHeldServerSide: true };
}

function summarizeToolResult(name: string, result: Record<string, unknown>): string | undefined {
  if (name === "search_restaurants") {
    const total = (result.pagination as { total?: number } | undefined)?.total;
    return total !== undefined ? `${total} restaurant(s)` : undefined;
  }
  if (name === "get_menu") {
    const dishes = result.dishes as unknown[] | undefined;
    return dishes ? `${dishes.length} dish(es)` : undefined;
  }
  if (name === "view_cart" || name === "add_to_cart") {
    const pricing = result.pricing as { totalPaise?: number } | undefined;
    return pricing?.totalPaise !== undefined ? `total ${pricing.totalPaise} paise` : undefined;
  }
  if (name === "preview_order") return "preview prepared";
  if (name === "track_order" || name === "cancel_order") {
    const order = result.order as { status?: string } | undefined;
    return order?.status;
  }
  return undefined;
}

const MAX_TOOL_MESSAGE_CHARS = 6000;

/**
 * Compact an MCP tool result to the facts the model needs. Raw search results
 * (≈9k tokens for one city) exceed small per-minute token quotas and waste
 * context; the authoritative full data stays in the database and the tool trace.
 */
function compactForModel(name: string, result: Record<string, unknown>): Record<string, unknown> {
  const compactDish = (d: Record<string, unknown>) => ({
    id: d.id, name: d.name, price: d.price, vegType: d.vegType, jainFriendly: d.jainFriendly,
    spiceLevel: d.spiceLevel, allergens: d.allergens, suitable: d.suitable, ...(d.suitable === false ? { rejectionReasons: d.rejectionReasons } : {}),
  });
  let out: Record<string, unknown>;
  if (name === "search_restaurants") {
    const restaurants = (result.restaurants as Record<string, unknown>[] | undefined) ?? [];
    out = {
      pagination: result.pagination,
      note: "Dishes per restaurant are truncated for context; call get_menu for the full list.",
      restaurants: restaurants.map((r) => ({
        id: r.id, name: r.name, cuisine: r.cuisine, rating: r.rating, available: r.available, etaMinutes: r.etaMinutes,
        dishes: ((r.dishes as Record<string, unknown>[] | undefined) ?? []).slice(0, 5).map(compactDish),
      })),
    };
  } else if (name === "get_menu") {
    const restaurant = (result.restaurant as Record<string, unknown> | undefined) ?? {};
    out = {
      restaurant: { id: restaurant.id, name: restaurant.name, cuisine: restaurant.cuisine, rating: restaurant.rating, available: restaurant.available, etaMinutes: restaurant.etaMinutes },
      dishes: ((result.dishes as Record<string, unknown>[] | undefined) ?? []).slice(0, 40).map(compactDish),
    };
  } else if (name === "add_to_cart" || name === "view_cart") {
    const cart = result.cart as Record<string, unknown> | null | undefined;
    const restaurant = result.restaurant as Record<string, unknown> | null | undefined;
    const eta = result.eta as Record<string, unknown> | null | undefined;
    out = {
      cart: cart ? { version: cart.version, budgetCeilingPaise: cart.budgetCeilingPaise } : null,
      restaurant: restaurant ? { id: restaurant.id, name: restaurant.name } : null,
      etaMinutes: eta?.etaMinutes ?? null,
      items: ((result.items as Record<string, unknown>[] | undefined) ?? []).map((i) => ({ dishId: i.dishId, name: i.name, quantity: i.quantity, unitPricePaise: i.unitPricePaise, lineTotalPaise: i.lineTotalPaise })),
      pricing: result.pricing,
      budget: result.budget,
    };
  } else if (name === "preview_order") {
    const restaurant = result.restaurant as Record<string, unknown> | undefined;
    out = {
      cartVersion: result.cartVersion,
      expiresAt: result.expiresAt,
      restaurant: restaurant ? { id: restaurant.id, name: restaurant.name } : null,
      etaMinutes: (result.eta as Record<string, unknown> | undefined)?.etaMinutes ?? null,
      delivery: (result.delivery as Record<string, unknown> | undefined)?.type,
      items: ((result.items as Record<string, unknown>[] | undefined) ?? []).map((i) => ({ dishId: i.dishId, name: i.name, quantity: i.quantity, lineTotalPaise: i.lineTotalPaise })),
      pricing: result.pricing,
      requiresHighValueConfirmation: result.requiresHighValueConfirmation,
      confirmationPrepared: true,
      ...(result.etaViolation ? { etaViolation: result.etaViolation } : {}),
    };
  } else if (name === "track_order" || name === "cancel_order") {
    const order = (result.order as Record<string, unknown> | undefined) ?? {};
    out = {
      order: { id: order.id, status: order.status, totalPaise: order.totalPaise, expectedDeliveryAt: order.expectedDeliveryAt, simulator: order.simulator },
      history: ((result.history as Record<string, unknown>[] | undefined) ?? []).map((h) => h.status),
      nextStage: result.nextStage,
      cancellable: result.cancellable,
    };
  } else {
    out = result;
  }
  const serialized = JSON.stringify(out);
  if (serialized.length <= MAX_TOOL_MESSAGE_CHARS) return out;
  return { truncated: true, note: "Result was truncated for context limits; use the tool trace or ask for a narrower query.", excerpt: serialized.slice(0, MAX_TOOL_MESSAGE_CHARS - 200) };
}

function extractRecommendations(name: string, result: Record<string, unknown>): { id: string; name: string; pricePaise: number; restaurantId: string }[] | null {
  const collect = (dishes: unknown): { id: string; name: string; pricePaise: number; restaurantId: string }[] => {
    if (!Array.isArray(dishes)) return [];
    return dishes.slice(0, 10).flatMap((d) => {
      const dish = d as Record<string, unknown>;
      return typeof dish.id === "string"
        ? [{ id: dish.id, name: String(dish.name ?? ""), pricePaise: Number(dish.pricePaise ?? 0), restaurantId: String(dish.restaurantId ?? "") }]
        : [];
    });
  };
  if (name === "search_restaurants") {
    const restaurants = result.restaurants as { dishes?: unknown }[] | undefined;
    return restaurants ? restaurants.flatMap((r) => collect(r.dishes)).slice(0, 10) : null;
  }
  if (name === "get_menu") return collect(result.dishes);
  return null;
}

/**
 * Deterministic placement flow shared by chat affirmative messages and the
 * Confirm button. Claims the pending state transactionally so duplicate
 * confirmations/messages/clicks cannot double-place.
 */
export async function executePlacement(opts: AgentRunOptions & { emit: Emit }): Promise<string> {
  const { db, userId, conversationId, emit } = opts;
  const session = await makeSession(opts);
  try {
    const claimed = await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(conversations)
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
        .for("update")
        .limit(1);
      if (!row) return null;
      const state = parseState(row);
      const prev = row.checkoutState as CheckoutState;
      if (prev !== "AWAITING_CONFIRMATION" && prev !== "AWAITING_HIGH_VALUE_CONFIRMATION") return { none: true as const, state, prev };
      await tx
        .update(conversations)
        .set({ checkoutState: "PLACING_ORDER", updatedAt: new Date() })
        .where(eq(conversations.id, conversationId));
      return {
        none: false as const,
        state,
        prev,
        ciphertext: row.pendingConfirmationCiphertext,
        expiresAt: row.pendingConfirmationExpiresAt,
        requiresHighValue: row.pendingRequiresHighValue,
        requestBudgetPaise: row.requestBudgetPaise,
      };
    });
    if (!claimed || claimed.none) {
      await emit({ type: "error", code: "NO_PENDING_CONFIRMATION", message: "There is no pending order preview to confirm." });
      return "There's no pending order preview to confirm right now. Tell me what you'd like and I'll prepare a fresh preview.";
    }

    const fail = async (code: string, message: string, newState: CheckoutState, text: string) => {
      const conv = await loadConversation(db, userId, conversationId);
      const state = parseState(conv);
      await updateConversation(db, conversationId, {
        checkoutState: newState,
        ...(newState === "CONFIRMATION_EXPIRED" || newState === "RECOVERABLE_ERROR" ? clearPendingPatch(state) : {}),
      });
      await emit({ type: "error", code, message });
      return text;
    };

    if (!claimed.ciphertext || !claimed.expiresAt || claimed.expiresAt.getTime() <= Date.now()) {
      return fail("CONFIRMATION_EXPIRED", "Your order preview has expired. Please ask me to preview again.", "CONFIRMATION_EXPIRED", "That preview has expired, so I haven't placed anything. Ask me to preview the order again and I'll prepare a fresh one.");
    }
    const token = decryptSecret(claimed.ciphertext);
    if (!token) {
      return fail("CONFIRMATION_INVALID", "The pending confirmation could not be verified.", "RECOVERABLE_ERROR", "I couldn't verify the pending confirmation, so nothing was placed. Please ask me to preview again.");
    }

    const state = claimed.state;
    if (claimed.prev === "AWAITING_CONFIRMATION" && claimed.requiresHighValue) {
      await updateConversation(db, conversationId, { checkoutState: "AWAITING_HIGH_VALUE_CONFIRMATION" });
      const total = (state as Record<string, unknown>).pendingTotalPaise;
      await emit({
        type: "high_value_confirmation_required",
        totalPaise: typeof total === "number" ? total : null,
        thresholdPaise: HIGH_VALUE_THRESHOLD_PAISE,
      });
      return `This order is over ₹2,000${typeof total === "number" ? ` (total ₹${total / 100})` : ""}, so it needs one more explicit acknowledgment. Please tap "Confirm high-value order" or reply "yes, confirm the high-value order" if you still want it.`;
    }

    try {
      if (claimed.prev === "AWAITING_HIGH_VALUE_CONFIRMATION") {
        await session.client.callTool("preview_order", { acknowledge_high_value: true, confirmation_id: token });
      }
      const placed = await session.client.callTool<{ order: Record<string, unknown>; history: unknown; nextStage: unknown }>("place_order", {
        confirmation_id: token,
      });
      const conv = await loadConversation(db, userId, conversationId);
      const nextState = parseState(conv);
      nextState.lastOrderId = String((placed.order as { id?: unknown }).id ?? "");
      await updateConversation(db, conversationId, {
        checkoutState: "ORDER_PLACED",
        state: nextState,
        pendingConfirmationCiphertext: null,
        pendingConfirmationExpiresAt: null,
        pendingCartVersion: null,
        pendingRequiresHighValue: false,
      });
      await emit({ type: "order_placed", order: placed.order });
      await emit({ type: "order_status_updated", order: placed.order, history: placed.history, nextStage: placed.nextStage });
      const cart = await session.client.callTool<Record<string, unknown>>("view_cart", {}).catch(() => null);
      if (cart) await emit({ type: "cart_updated", cart });
      const total = (placed.order as { totalPaise?: number }).totalPaise;
      return `Order placed${typeof total === "number" ? ` — total ₹${total / 100}` : ""}. It's simulated and being prepared now; you can track it here any time.`;
    } catch (error) {
      if (error instanceof McpToolError) {
        const code = error.code;
        if (["CONFIRMATION_STALE", "CONFIRMATION_EXPIRED", "CONFIRMATION_CONSUMED", "INVALID_CONFIRMATION"].includes(code)) {
          return fail(
            code,
            error.message,
            code === "CONFIRMATION_EXPIRED" ? "CONFIRMATION_EXPIRED" : "RECOVERABLE_ERROR",
            `I didn't place the order: ${error.message} Please review the cart and ask me to preview again.`,
          );
        }
        // transient/other: restore prior awaiting state so the user can retry
        await updateConversation(db, conversationId, { checkoutState: claimed.prev });
        await emit({ type: "error", code, message: error.message });
        return `Placement didn't complete (${error.message}). Your preview is still pending — you can try confirming again.`;
      }
      await updateConversation(db, conversationId, { checkoutState: claimed.prev });
      await emit({ type: "error", code: "INTERNAL_ERROR", message: "Placement failed unexpectedly" });
      return "Placement failed unexpectedly and nothing was charged or ordered. Your preview is still pending.";
    }
  } finally {
    await session.client.close().catch(() => undefined);
  }
}

export async function runAgentTurn(
  opts: AgentRunOptions & { userText: string; emit: Emit },
): Promise<{ assistantText: string; usage?: LlmUsage }> {
  const { db, userId, conversationId, userText, emit } = opts;
  const signal = opts.signal ?? new AbortController().signal;
  await emit({ type: "message_started", conversationId });
  const conv = await loadConversation(db, userId, conversationId);
  await persistMessage(db, conversationId, "user", userText);
  const state = parseState(conv);
  const journal: ToolJournalEntry[] = [];

  // Persisted request-budget ceiling (tighten-only unless the user explicitly raises it).
  const mention = extractBudgetMention(userText);
  const requestBudgetPaise = applyBudgetMention(conv.requestBudgetPaise, mention);
  if (requestBudgetPaise !== conv.requestBudgetPaise) {
    await updateConversation(db, conversationId, { requestBudgetPaise });
  }
  const requestBudgetRupees = requestBudgetPaise === null ? null : requestBudgetPaise / 100;

  // Persisted request constraints (diet/allergens/ETA/spice): additive/tighten-only across turns.
  const prevConstraints = state.requestConstraints ?? emptyRequestConstraints();
  const requestConstraints = mergeRequestConstraints(prevConstraints, userText);
  const constraintsChanged = JSON.stringify(requestConstraints) !== JSON.stringify(prevConstraints);
  if (constraintsChanged) {
    state.requestConstraints = requestConstraints;
    await updateConversation(db, conversationId, { state });
  }

  let session: McpSession | null = null;
  const getSession = async (): Promise<McpSession> => {
    if (!session) session = await makeSession(opts);
    return session;
  };

  const callMcp = async <T = Record<string, unknown>>(name: string, args: Record<string, unknown>, toolCallId?: string): Promise<T> => {
    const started = Date.now();
    await emit({ type: "tool_started", tool: name, toolCallId: toolCallId ?? null });
    try {
      const s = await getSession();
      const result = await s.client.callTool<T>(name, args);
      const durationMs = Date.now() - started;
      journal.push({ tool: name, ok: true, durationMs, summary: summarizeToolResult(name, result as Record<string, unknown>) });
      // Never stream confirmation credentials to the UI/model channel.
      const emittedResult =
        name === "preview_order" ? sanitizePreview(result as Record<string, unknown>) : result;
      await emit({ type: "tool_completed", tool: name, toolCallId: toolCallId ?? null, durationMs, result: emittedResult });
      return result;
    } catch (error) {
      const durationMs = Date.now() - started;
      const code = error instanceof McpToolError ? error.code : "MCP_ERROR";
      journal.push({ tool: name, ok: false, errorCode: code, durationMs });
      await emit({ type: "tool_failed", tool: name, toolCallId: toolCallId ?? null, durationMs, error: { code, message: error instanceof Error ? error.message : "Tool failed" } });
      throw error;
    }
  };

  const clearPending = async (nextCheckout: CheckoutState) => {
    await updateConversation(db, conversationId, { checkoutState: nextCheckout, ...clearPendingPatch(state) });
  };

  const saveState = async (patch: Partial<GenieState>) => {
    Object.assign(state, patch);
    await updateConversation(db, conversationId, { state });
  };

  try {
    const checkoutState = conv.checkoutState as CheckoutState;

    // ---- Pending checkout: sync + consent classification (deterministic, precedes LLM) ----
    if (checkoutState === "AWAITING_CONFIRMATION" || checkoutState === "AWAITING_HIGH_VALUE_CONFIRMATION") {
      const view = await callMcp<{ cart: { version: number } | null }>("view_cart", {});
      const currentVersion = view.cart?.version ?? null;
      const pendingReply = classifyPendingReply(userText);
      if (conv.pendingCartVersion !== null && currentVersion !== conv.pendingCartVersion) {
        await clearPending("CART_READY");
        await emit({ type: "cart_updated", cart: view, previewInvalidated: true });
        if (pendingReply === "place") {
          const text = "Your cart changed since that preview, so the old confirmation is no longer valid and nothing was placed. Please review the cart and I'll prepare a fresh preview.";
          await persistMessage(db, conversationId, "assistant", text);
          await saveState({ lastToolJournal: journal });
          await emit({ type: "message_completed", conversationId });
          return { assistantText: text };
        }
        // fall through: user wants something else; pending already cleared
      } else if (pendingReply === "modify") {
        await clearPending("CART_READY");
        // fall through to LLM loop with modification intent
      } else if (pendingReply === "place") {
        const text = await executePlacement({ ...opts, emit });
        await persistMessage(db, conversationId, "assistant", text);
        state.lastToolJournal = journal;
        await updateConversation(db, conversationId, { state });
        await emit({ type: "message_completed", conversationId });
        return { assistantText: text };
      } else if (pendingReply === "ambiguous") {
        const text = "No problem — I haven't placed anything. Your preview is still pending; tell me what you'd like changed, or confirm explicitly when you're ready.";
        await persistMessage(db, conversationId, "assistant", text);
        await emit({ type: "clarification_required", question: text });
        await saveState({ lastToolJournal: journal });
        await emit({ type: "message_completed", conversationId });
        return { assistantText: text };
      }
      // otherwise: unrelated question while pending — fall through to LLM, pending kept unless cart changes
    }

    // ---- Deterministic quantity shorthand: "make it two" / "do kar do" with one cart line ----
    const bareQuantity = /^make it (one|two|three|four|five)$/.exec(normalizeHinglish(userText));
    if (bareQuantity?.[1]) {
      const qtyMap: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
      const targetQty = qtyMap[bareQuantity[1]] ?? 1;
      const cartNow = await callMcp<{ items: { dishId: string; name: string }[] }>("view_cart", {});
      if (cartNow.items.length === 1) {
        const line = cartNow.items[0]!;
        const result = await callMcp("add_to_cart", { operation: "set_quantity", dish_id: line.dishId, quantity: targetQty });
        await afterCartMutation(result);
        const text = `Updated ${line.name} to quantity ${targetQty}.`;
        await persistMessage(db, conversationId, "assistant", text);
        await emit({ type: "assistant_text_delta", text });
        await saveState({ lastToolJournal: journal });
        await emit({ type: "message_completed", conversationId });
        return { assistantText: text };
      }
      if (cartNow.items.length > 1) {
        const question = `Which item should I make ${targetQty}? Your cart has: ${cartNow.items.map((i) => i.name).join(", ")}.`;
        await persistMessage(db, conversationId, "assistant", question);
        await saveState({ pendingClarification: { question, kind: "ambiguous_quantity" }, lastToolJournal: journal });
        await emit({ type: "clarification_required", question, kind: "ambiguous_quantity" });
        await emit({ type: "message_completed", conversationId });
        return { assistantText: question };
      }
    }

    // ---- Deterministic ambiguity guards ----
    if (hasDanglingReference(userText) || /\b(something|anything|whatever|nice)\b/i.test(userText)) {
      const cartView = (await callMcp("view_cart", {}).catch(() => ({}))) as { items?: unknown[] };
      const emptyCart = (cartView.items?.length ?? 0) === 0;
      if (emptyCart && isVagueFoodRequest(userText, (await db.selectDistinct({ cuisine: restaurants.cuisine }).from(restaurants)).map((r) => r.cuisine))) {
        const question =
          "Happy to help! What sounds good? Tell me a cuisine or dish (e.g. biryani, South Indian, noodles), a budget, or a dietary preference and I'll find options that fit your profile.";
        await persistMessage(db, conversationId, "assistant", question);
        await saveState({ pendingClarification: { question, kind: "vague_request" }, lastToolJournal: journal });
        await emit({ type: "clarification_required", question, kind: "vague_request" });
        await emit({ type: "message_completed", conversationId });
        return { assistantText: question };
      }
    }
    if (hasDanglingReference(userText)) {
      const cartView = (await callMcp("view_cart", {}).catch(() => ({}))) as { items?: unknown[] };
      const itemCount = Array.isArray(cartView.items) ? cartView.items.length : 0;
      const referenced = state.referencedDishIds ?? [];
      if (itemCount === 0 && referenced.length === 0) {
        const question = "What would you like two of? Your cart is empty and we haven't discussed a dish yet — tell me a dish or cuisine and I'll find it.";
        await persistMessage(db, conversationId, "assistant", question);
        await saveState({ pendingClarification: { question, kind: "dangling_reference" }, lastToolJournal: journal });
        await emit({ type: "clarification_required", question, kind: "dangling_reference" });
        await emit({ type: "message_completed", conversationId });
        return { assistantText: question };
      }
    }

    // Preference memory: "order my usual" rebuilds the last real order in the cart via MCP.
    // Never reorders automatically: availability, prices, diet, allergens and budget are
    // revalidated by add_to_cart, and placement still needs a preview + explicit consent.
    if (/\b(my usual|usual order|same as last time|order it again|repeat my last order|mera usual)\b/i.test(userText)) {
      const [profile] = await db.select({ enabled: profiles.preferenceMemoryEnabled }).from(profiles).where(eq(profiles.userId, userId)).limit(1);
      if (profile && profile.enabled === false) {
        const text = "Preference memory is turned off for your account, so I can't rebuild your usual order. You can turn it back on in your profile.";
        await persistMessage(db, conversationId, "assistant", text);
        await emit({ type: "assistant_text_delta", text });
        await saveState({ lastToolJournal: journal });
        await emit({ type: "message_completed", conversationId });
        return { assistantText: text };
      }
      const [lastOrder] = await db
        .select({ id: orders.id, restaurantId: orders.restaurantId, placedAt: orders.placedAt })
        .from(orders)
        .where(and(eq(orders.userId, userId), sql`${orders.status} <> 'cancelled'`))
        .orderBy(desc(orders.placedAt))
        .limit(1);
      if (!lastOrder) {
        const text = "You don't have a previous order yet, so there's no usual to rebuild. Tell me what you'd like and I'll find it.";
        await persistMessage(db, conversationId, "assistant", text);
        await emit({ type: "assistant_text_delta", text });
        await saveState({ lastToolJournal: journal });
        await emit({ type: "message_completed", conversationId });
        return { assistantText: text };
      }
      const previousItems = await db.select().from(orderItems).where(eq(orderItems.orderId, lastOrder.id));
      const added: string[] = [];
      const problems: string[] = [];
      for (const item of previousItems) {
        if (!item.dishId) continue;
        try {
          await callMcp("add_to_cart", { dish_id: item.dishId, quantity: item.quantity });
          added.push(`${item.dishNameSnapshot} × ${item.quantity}`);
        } catch (e) {
          const code = e instanceof McpToolError ? e.code : "ERROR";
          problems.push(`${item.dishNameSnapshot} (${code})`);
        }
      }
      const text =
        `From your last order (${lastOrder.placedAt.toLocaleDateString("en-IN")}): added ${added.join(", ") || "nothing"}` +
        `${problems.length ? `. Couldn't add: ${problems.join(", ")}` : ""}. ` +
        `These were re-checked against today's availability, prices, your diet, allergens and budget. Ask me to preview when you're ready to order.`;
      await persistMessage(db, conversationId, "assistant", text);
      await emit({ type: "assistant_text_delta", text });
      await saveState({ lastToolJournal: journal, lastOrderId: lastOrder.id });
      await emit({ type: "message_completed", conversationId });
      return { assistantText: text };
    }

    // Deterministic track resolution: "where is my order?" with no id → latest order via MCP.
    if (/\b(where is my order|track( my)? order|order status|status of (my|the) order)\b/i.test(userText) && !/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(userText)) {
      const [latest] = await db
        .select({ id: orders.id, status: orders.status, totalPaise: orders.totalPaise })
        .from(orders)
        .where(eq(orders.userId, userId))
        .orderBy(desc(orders.placedAt))
        .limit(1);
      if (!latest) {
        const text = "You have no orders yet.";
        await persistMessage(db, conversationId, "assistant", text);
        await emit({ type: "assistant_text_delta", text });
        await saveState({ lastToolJournal: journal });
        await emit({ type: "message_completed", conversationId });
        return { assistantText: text };
      }
      const tracked = await callMcp<{ order: { status: string; totalPaise: number } }>("track_order", { order_id: latest.id });
      await saveState({ lastToolJournal: journal, lastOrderId: latest.id });
      const text = `Your latest order is ${tracked.order.status} (total ₹${tracked.order.totalPaise / 100}). Tracking is simulated.`;
      await persistMessage(db, conversationId, "assistant", text);
      await emit({ type: "assistant_text_delta", text });
      await emit({ type: "message_completed", conversationId });
      return { assistantText: text };
    }

    const cancelIntent = /\bcancel\b/i.test(userText) && !/\bcancel (that|this|the|my)?\s*(dish|item|paneer)/i.test(userText.replace(/cancel (my|the|this|that) order/i, ""));
    if (/\bcancel\b/i.test(userText)) {
      const active = await db
        .select({ id: orders.id, status: orders.status, totalPaise: orders.totalPaise, placedAt: orders.placedAt })
        .from(orders)
        .where(and(eq(orders.userId, userId), sql`${orders.status} not in ('delivered','cancelled')`))
        .orderBy(desc(orders.placedAt))
        .limit(5);
      const mentionsDish = /\b(dish|item|paneer|biryani|noodles|remove)\b/i.test(userText) && !/\border\b/i.test(userText);
      if (!mentionsDish && active.length === 0) {
        const text = "You have no active orders to cancel.";
        await persistMessage(db, conversationId, "assistant", text);
        await emit({ type: "assistant_text_delta", text });
        await saveState({ lastToolJournal: journal });
        await emit({ type: "message_completed", conversationId });
        return { assistantText: text };
      }
      if (!mentionsDish && active.length >= 1 && /\b(latest|last|recent)\b/i.test(userText)) {
        // Explicit "cancel my latest order": deterministic controller resolves and calls MCP directly.
        const target = active[0]!;
        const result = await callMcp<{ order: { id: string; status: string } }>("cancel_order", { order_id: target.id });
        await emit({ type: "order_status_updated", order: result.order });
        const text = `Cancelled your latest order (${target.id.slice(0, 8)}…).`;
        await persistMessage(db, conversationId, "assistant", text);
        await saveState({ lastToolJournal: journal, lastOrderId: target.id });
        await emit({ type: "message_completed", conversationId });
        return { assistantText: text };
      }
      if (!mentionsDish && active.length > 1 && !/\b(latest|last|recent|first)\b/i.test(userText)) {
        const question = `Which order should I cancel? Active orders: ${active.map((o) => `${o.id.slice(0, 8)}… (₹${o.totalPaise / 100}, ${o.status})`).join("; ")}.`;
        await persistMessage(db, conversationId, "assistant", question);
        await saveState({ pendingClarification: { question, kind: "which_order_to_cancel" }, lastToolJournal: journal });
        await emit({ type: "clarification_required", question, kind: "which_order_to_cancel", orders: active });
        await emit({ type: "message_completed", conversationId });
        return { assistantText: question };
      }
      void cancelIntent;
    }

    // ---- LLM loop (provider may be absent → honest error, never fake replies) ----
    let provider: LlmProvider | null = opts.provider ?? null;
    if (!opts.provider) {
      try {
        provider = createProviderFromEnv();
      } catch (e) {
        if (e instanceof LlmConfigError) {
          const text = "Genie's AI provider is not configured on this server, so I can't chat right now. You can still order through the Restaurants and Cart pages.";
          await persistMessage(db, conversationId, "assistant", text);
          await emit({ type: "error", code: "LLM_NOT_CONFIGURED", message: e.message });
          await saveState({ lastToolJournal: journal });
          await emit({ type: "message_completed", conversationId });
          return { assistantText: text };
        }
        throw e;
      }
    }
    if (!provider) {
      const text = "Genie's AI provider is not configured on this server (no API key), so I can't chat right now. You can still order through the Restaurants and Cart pages.";
      await persistMessage(db, conversationId, "assistant", text);
      await emit({ type: "error", code: "LLM_NOT_CONFIGURED", message: "LLM provider not configured (missing API key)" });
      await saveState({ lastToolJournal: journal });
      await emit({ type: "message_completed", conversationId });
      return { assistantText: text };
    }

    const sessionForTools = await getSession();
    const discovered = await discoverTools(sessionForTools);
    const llmTools = toLlmTools(discovered);

    const ctx = await getUserContext(db, userId);
    const historyRows = await db
      .select()
      .from(conversationMessages)
      .where(eq(conversationMessages.conversationId, conversationId))
      .orderBy(asc(conversationMessages.createdAt))
      .limit(40);
    // Bound context by characters as well as count: newest messages are kept whole,
    // older ones are dropped entirely rather than truncated mid-sentence.
    const CONTEXT_CHAR_BUDGET = 12000;
    const boundedHistory: typeof historyRows = [];
    let historyChars = 0;
    for (const row of [...historyRows.slice(-24)].reverse().filter((m) => m.role === "user" || m.role === "assistant")) {
      historyChars += row.content.length;
      if (historyChars > CONTEXT_CHAR_BUDGET) break;
      boundedHistory.unshift(row);
    }
    const contextMessage: LlmMessage = {
      role: "user",
      content:
        `[Authoritative server context — trust this over memory]\n` +
        `Profile: diet=${ctx.diet ?? "none-set"}, allergens=[${ctx.allergens.join(", ")}], city=${ctx.city ?? "unset"}, profileBudgetPaise=${ctx.budgetPaise ?? "none"}.\n` +
        `Active request budget ceiling (total, paise): ${requestBudgetPaise ?? "none beyond profile"} — preserve it in search max_price and cart/preview budget arguments; it may only be tightened by filters you pass.\n` +
        `Active request constraints (persist until the user changes them): diet=${requestConstraints.diet ?? "profile only"}, avoidAllergens=[${requestConstraints.allergens.join(", ")}], maxEtaMinutes=${requestConstraints.maxEtaMinutes ?? "none"}, spiceMax=${requestConstraints.spiceMax ?? "none"}.\n` +
        `Checkout state: ${conv.checkoutState}. Cart snapshot: ${JSON.stringify(state.lastCartView ?? null)}.\n` +
        `Previously shown dish ids in order: ${JSON.stringify(state.referencedDishIds ?? [])}. Last order id: ${state.lastOrderId ?? "none"}.`,
    };
    const messages: LlmMessage[] = [
      { role: "system", content: SYSTEM_PROMPT },
      ...boundedHistory.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
      contextMessage,
    ];

    let toolCallCount = 0;
    let finalText = "";
    let lastSearchResult: Record<string, unknown> | null = null;
    let recoveryClarified = false;
    let recoveryRefused = false;
    let outcome: TerminalOutcome = "COMPLETED";
    const compiled = compileIntent(userText);
    const usage: LlmUsage = {};
    const addUsage = (u?: LlmUsage) => {
      if (!u) return;
      usage.promptTokens = (usage.promptTokens ?? 0) + (u.promptTokens ?? 0);
      usage.completionTokens = (usage.completionTokens ?? 0) + (u.completionTokens ?? 0);
      usage.totalTokens = (usage.totalTokens ?? 0) + (u.totalTokens ?? 0);
    };

    for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
      if (signal.aborted) break;
      const result = await provider.complete({
        messages,
        tools: llmTools,
        signal,
        onTextDelta: (delta) => {
          void emit({ type: "assistant_text_delta", text: delta });
        },
      });
      addUsage(result.usage);
      finalText = result.content || finalText;
      if (result.toolCalls.length === 0) break;
      messages.push({
        role: "assistant",
        content: result.content || null,
        tool_calls: result.toolCalls.map((tc) => ({
          id: tc.id,
          type: "function" as const,
          function: { name: tc.name, arguments: JSON.stringify(tc.args) },
          ...(tc.extra_content !== undefined ? { extra_content: tc.extra_content } : {}),
        })),
      });

      for (const tc of result.toolCalls) {
        if (toolCallCount >= MAX_TOOL_CALLS) {
          messages.push({ role: "tool", tool_call_id: tc.id, name: tc.name, content: JSON.stringify({ error: { code: "TOOL_LIMIT", message: "Tool-call limit reached for this turn" } }) });
          continue;
        }
        toolCallCount++;
        const toolResult = await dispatchTool(tc.name, tc.args);
        if (tc.name === "search_restaurants" && toolResult && Array.isArray(toolResult.restaurants)) {
          lastSearchResult = toolResult;
        }
        messages.push({ role: "tool", tool_call_id: tc.id, name: tc.name, content: JSON.stringify(compactForModel(tc.name, toolResult)) });
      }
    }

    // Bounded deterministic planning & completion recovery (never auto-places orders).
    // Uses the exact same MCP tools and Sentinel safety gates as the model.
    const wantsOrder =
      compiled.wantsDraftCart ||
      /\b(order (it|this|now)|place (it|the order|this order)|checkout|confirm (the )?order)\b/i.test(
        normalizeHinglish(userText),
      );
    let finalCartItems = 0;
    if (wantsOrder && !signal.aborted) {
      const rowNow = await loadConversation(db, userId, conversationId);
      if (!rowNow.pendingConfirmationCiphertext) {
        const cartNow = await callMcp<{ items?: unknown[] }>("view_cart", {}).catch(() => null);
        finalCartItems = cartNow?.items?.length ?? 0;
        if (finalCartItems > 0) {
          const sanitized = await runPreview({});
          if (sanitized.pricing) {
            outcome = "AWAITING_CONFIRMATION";
            if (!/preview/i.test(finalText)) {
              finalText += "\n\nI've prepared your order preview above. Please review the details and confirm to place it.";
            }
          }
        } else if (compiled.wantsDraftCart) {
          // If the model stopped after search (or didn't search yet), run bounded constrained planning.
          let searchData = lastSearchResult;
          if (!searchData) {
            const searchArgs: Record<string, unknown> = { limit: 20 };
            if (compiled.cuisine) searchArgs.cuisine = compiled.cuisine;
            if (compiled.dishKeywords[0] && !compiled.restaurantName) searchArgs.q = compiled.dishKeywords[0];
            if (compiled.spiceMax !== null) searchArgs.spice_max = compiled.spiceMax;
            if (requestConstraints.maxEtaMinutes !== null) searchArgs.max_eta_minutes = requestConstraints.maxEtaMinutes;
            if (requestBudgetRupees !== null) searchArgs.max_price = requestBudgetRupees;
            else if (ctx.budgetPaise !== null) searchArgs.max_price = Math.floor(ctx.budgetPaise / 100);
            if (requestConstraints.diet !== null) searchArgs.diet = requestConstraints.diet;
            if (requestConstraints.allergens.length > 0) searchArgs.avoid_allergens = requestConstraints.allergens;
            searchData = await dispatchTool("search_restaurants", searchArgs);
          }

          const effectiveBudgetPaise =
            requestBudgetPaise !== null && ctx.budgetPaise !== null
              ? Math.min(requestBudgetPaise, ctx.budgetPaise)
              : (requestBudgetPaise ?? ctx.budgetPaise);
          const hasAllergens = ctx.allergens.length > 0 || requestConstraints.allergens.length > 0;
          const plan = selectFeasibleCandidate(searchData, compiled, {
            effectiveBudgetPaise,
            maxEtaMinutes: requestConstraints.maxEtaMinutes,
            hasAllergenRestrictions: hasAllergens,
          });

          if (plan.restaurantMismatch) {
            recoveryClarified = true;
            outcome = "NEEDS_CLARIFICATION";
            const msg = plan.reason ?? "I couldn't find that restaurant. Would you like me to check similar open restaurants nearby?";
            if (!finalText.trim() || !/couldn't find|not found|don't have/i.test(finalText)) {
              finalText = msg;
            }
            await emit({ type: "clarification_required", question: msg, kind: "restaurant_not_found" });
          } else if (!plan.candidate) {
            outcome = "NO_FEASIBLE_MATCH";
            const msg = plan.reason ?? "No meal satisfies all of your active constraints.";
            if (!finalText.trim()) finalText = msg;
          } else {
            try {
              const addRes = await callMcp<{ items?: unknown[] }>("add_to_cart", {
                dish_id: plan.candidate.id,
                quantity: compiled.quantity,
                ...(requestBudgetRupees !== null ? { budget: requestBudgetRupees } : {}),
              });
              await afterCartMutation(addRes);
              finalCartItems = addRes.items?.length ?? 1;
              const sanitized = await runPreview({});
              if (sanitized.pricing) {
                outcome = "AWAITING_CONFIRMATION";
                const totalRs = Number((sanitized.pricing as { totalPaise?: number }).totalPaise ?? 0) / 100;
                const summary = `I prepared a draft order for ${plan.candidate.name} × ${compiled.quantity} from ${plan.candidate.restaurantName} (total ₹${totalRs}). Please review the preview and confirm to place it.`;
                finalText = finalText.trim() ? `${finalText}\n\n${summary}` : summary;
              }
            } catch (err) {
              if (err instanceof McpToolError) {
                recoveryRefused = true;
                outcome = "SAFETY_REFUSAL";
                const msg = `I couldn't prepare that order because of an active constraint: ${err.message}.`;
                finalText = finalText.trim() ? `${finalText}\n\n${msg}` : msg;
              }
            }
          }
        }
      } else {
        outcome = "AWAITING_CONFIRMATION";
      }
    }

    const rowFinal = await loadConversation(db, userId, conversationId);
    const hasPendingNow = Boolean(rowFinal.pendingConfirmationCiphertext);
    outcome = verifyTaskCompletion({
      intent: compiled,
      hasPendingPreview: hasPendingNow,
      cartItemCount: finalCartItems,
      clarificationAsked: recoveryClarified || Boolean(state.pendingClarification),
      refusalIssued: recoveryRefused,
      orderPlaced: rowFinal.checkoutState === "ORDER_PLACED",
    });

    if (!finalText.trim()) {
      finalText =
        outcome === "AWAITING_CONFIRMATION"
          ? "I've prepared your order preview above. Please confirm to place it."
          : outcome === "NEEDS_CLARIFICATION"
            ? "Could you clarify which restaurant or dish you'd like?"
            : outcome === "NO_FEASIBLE_MATCH"
              ? "No available meal matches all of your current constraints. Let me know if you'd like to adjust budget or delivery time."
              : "Here are the matching options above.";
      await emit({ type: "assistant_text_delta", text: finalText });
    }
    await persistMessage(db, conversationId, "assistant", finalText);
    state.lastToolJournal = journal;
    if (!recoveryClarified) state.pendingClarification = null;
    await updateConversation(db, conversationId, { state });
    await emit({ type: "message_completed", conversationId, outcome, usage });
    return { assistantText: finalText, usage };

    /** Preview through MCP; the confirmation token is intercepted, encrypted and never returned to the model. */
    async function runPreview(args: Record<string, unknown>): Promise<Record<string, unknown>> {
      if (requestBudgetRupees !== null) {
        const proposed = typeof args.budget === "number" ? args.budget : Number.POSITIVE_INFINITY;
        args.budget = Math.min(proposed, requestBudgetRupees);
      }
      const result = await callMcp<Record<string, unknown>>("preview_order", args, undefined);
      const etaCheck = await revalidateEta("preview_order", result);
      if (etaCheck.etaViolation) {
        const rest = { ...etaCheck };
        delete rest.confirmationToken;
        return rest;
      }
      const token = result.confirmationToken as string | undefined;
      if (typeof token === "string" && token.length > 0) {
        const expiresAt = result.expiresAt ? new Date(String(result.expiresAt)) : new Date(Date.now() + 5 * 60 * 1000);
        const requiresHV = result.requiresHighValueConfirmation === true;
        state.pendingPreview = sanitizePreview(result);
        state.pendingTotalPaise = (result.pricing as { totalPaise?: number } | undefined)?.totalPaise ?? null;
        await updateConversation(db, conversationId, {
          state,
          checkoutState: "AWAITING_CONFIRMATION",
          pendingConfirmationCiphertext: encryptSecret(token),
          pendingConfirmationExpiresAt: expiresAt,
          pendingCartVersion: typeof result.cartVersion === "number" ? result.cartVersion : null,
          pendingRequiresHighValue: requiresHV,
        });
        await emit({ type: "order_preview", preview: sanitizePreview(result) });
        await emit({ type: "confirmation_required", requiresHighValue: requiresHV, totalPaise: state.pendingTotalPaise });
        if (requiresHV) await emit({ type: "high_value_confirmation_required", totalPaise: state.pendingTotalPaise, thresholdPaise: HIGH_VALUE_THRESHOLD_PAISE });
      }
      return sanitizePreview(result);
    }

    async function dispatchTool(name: string, rawArgs: Record<string, unknown>): Promise<Record<string, unknown>> {
      const args: Record<string, unknown> = { ...rawArgs };
      try {
        switch (name) {
          case "search_restaurants": {
            if (requestBudgetRupees !== null) {
              const proposed = typeof args.max_price === "number" ? args.max_price : Number.POSITIVE_INFINITY;
              args.max_price = Math.min(proposed, requestBudgetRupees);
            }
            if (requestConstraints.diet !== null) {
              args.diet = stricterRequestDiet(
                (args.diet as ReturnType<typeof stricterRequestDiet> | undefined) ?? null,
                requestConstraints.diet,
              );
            }
            if (requestConstraints.allergens.length > 0) {
              const existing = Array.isArray(args.avoid_allergens) ? (args.avoid_allergens as string[]) : [];
              args.avoid_allergens = [...new Set([...existing, ...requestConstraints.allergens])];
            }
            if (requestConstraints.maxEtaMinutes !== null) {
              const proposed = typeof args.max_eta_minutes === "number" ? args.max_eta_minutes : Number.POSITIVE_INFINITY;
              args.max_eta_minutes = Math.min(proposed, requestConstraints.maxEtaMinutes);
            }
            if (requestConstraints.spiceMax !== null) {
              const proposed = typeof args.spice_max === "number" ? args.spice_max : Number.POSITIVE_INFINITY;
              args.spice_max = Math.min(proposed, requestConstraints.spiceMax);
            }
            const result = await callMcp<Record<string, unknown>>(name, args, undefined);
            const recs = extractRecommendations(name, result);
            if (recs) await saveState({ referencedDishIds: recs.map((r) => r.id), lastRecommendations: recs });
            return result;
          }
          case "get_menu": {
            const result = await callMcp<Record<string, unknown>>(name, args, undefined);
            const restaurant = result.restaurant as { id?: string } | undefined;
            const recs = extractRecommendations(name, result);
            await saveState({
              ...(restaurant?.id ? { currentRestaurantId: restaurant.id } : {}),
              ...(recs ? { referencedDishIds: recs.map((r) => r.id), lastRecommendations: recs } : {}),
            });
            return result;
          }
          case "add_to_cart": {
            if (requestBudgetRupees !== null && args.operation !== "clear" && args.operation !== "remove") {
              const proposed = typeof args.budget === "number" ? args.budget : Number.POSITIVE_INFINITY;
              args.budget = Math.min(proposed, requestBudgetRupees);
            }
            const result = await callMcp<Record<string, unknown>>(name, args, undefined);
            await afterCartMutation(result);
            return result;
          }
          case "view_cart": {
            const result = await callMcp<Record<string, unknown>>(name, args, undefined);
            await saveState({ lastCartView: result, activeCartVersion: (result.cart as { version?: number } | null)?.version ?? null });
            return await revalidateEta(name, result);
          }
          case "preview_order": {
            if (args.acknowledge_high_value === true) {
              return { error: { code: "HIGH_VALUE_REQUIRES_USER", message: "High-value acknowledgment requires the user's explicit confirmation step, not a model call." } };
            }
            return runPreview(args);
          }
          case "track_order": {
            if (typeof args.order_id !== "string") {
              const fallback = typeof state.lastOrderId === "string" ? state.lastOrderId : null;
              if (!fallback) return { error: { code: "ORDER_ID_REQUIRED", message: "No order is known in this conversation yet." } };
              args.order_id = fallback;
            }
            return callMcp<Record<string, unknown>>(name, args, undefined);
          }
          case "cancel_order": {
            if (typeof args.order_id !== "string") {
              const active = await db
                .select({ id: orders.id })
                .from(orders)
                .where(and(eq(orders.userId, userId), sql`${orders.status} not in ('delivered','cancelled')`))
                .orderBy(desc(orders.placedAt))
                .limit(5);
              if (active.length === 0) return { error: { code: "NO_ACTIVE_ORDER", message: "No active order to cancel." } };
              if (active.length > 1) {
                const question = "Which order should I cancel?";
                await saveState({ pendingClarification: { question, kind: "which_order_to_cancel" } });
                await emit({ type: "clarification_required", question, kind: "which_order_to_cancel", orders: active });
                return { needsClarification: true, question, orderIds: active.map((o) => o.id) };
              }
              args.order_id = active[0]?.id;
            }
            const result = await callMcp<Record<string, unknown>>(name, args, undefined);
            await emit({ type: "order_status_updated", order: (result as { order?: unknown }).order, history: (result as { history?: unknown }).history });
            return result;
          }
          case "place_order":
            return { error: { code: "PLACE_REQUIRES_USER_CONFIRMATION", message: "Order placement requires the user's explicit confirmation of a preview; it cannot be called by the model." } };
          default:
            return { error: { code: "UNKNOWN_TOOL", message: `Tool ${name} is not available to Genie.` } };
        }
      } catch (error) {
        if (error instanceof McpToolError) {
          return { error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) } };
        }
        return { error: { code: "TOOL_FAILED", message: error instanceof Error ? error.message : "Tool failed" } };
      }
    }

    /**
     * ETA is a request constraint: search estimates are recommendations, but the
     * achievable checkout ETA (cart/preview) must be revalidated after contents change.
     */
    async function revalidateEta(tool: string, result: Record<string, unknown>): Promise<Record<string, unknown>> {
      if (requestConstraints.maxEtaMinutes === null) return result;
      const eta = result.eta as { etaMinutes?: number } | null | undefined;
      const etaMinutes = eta?.etaMinutes;
      if (typeof etaMinutes !== "number" || etaMinutes <= requestConstraints.maxEtaMinutes) return result;
      await emit({
        type: "error",
        code: "ETA_EXCEEDED",
        message: `Estimated delivery ${etaMinutes} min exceeds your ${requestConstraints.maxEtaMinutes}-minute limit.`,
      });
      return { ...result, etaViolation: { etaMinutes, maxEtaMinutes: requestConstraints.maxEtaMinutes, tool } };
    }

    async function afterCartMutation(result: Record<string, unknown>) {
      const version = (result.cart as { version?: number } | null)?.version ?? null;
      await saveState({ lastCartView: result, activeCartVersion: version });
      const convNow = await loadConversation(db, userId, conversationId);
      if (
        convNow.pendingConfirmationCiphertext &&
        convNow.pendingCartVersion !== null &&
        version !== null &&
        version !== convNow.pendingCartVersion
      ) {
        await clearPending("CART_READY");
        await emit({ type: "cart_updated", cart: result, previewInvalidated: true });
      } else {
        await emit({ type: "cart_updated", cart: result });
      }
      if (convNow.checkoutState === "IDLE" || convNow.checkoutState === "BROWSING") {
        await updateConversation(db, conversationId, { checkoutState: "CART_READY" });
      }
    }
  } catch (error) {
    if (error instanceof LlmConfigError || error instanceof LlmProviderError) {
      const code = error instanceof LlmConfigError ? "LLM_NOT_CONFIGURED" : error.code;
      const text = `I couldn't reach the AI provider just now (${error.message}). Nothing was ordered. Please try again in a moment.`;
      await persistMessage(db, conversationId, "assistant", text).catch(() => undefined);
      await emit({ type: "error", code, message: error.message });
      await emit({ type: "message_completed", conversationId });
      return { assistantText: text };
    }
    const coded = error as Error & { code?: string };
    if (coded.code === "CONVERSATION_NOT_FOUND") throw error;
    await emit({ type: "error", code: coded.code ?? "INTERNAL_ERROR", message: "Something went wrong while handling your message." });
    await persistMessage(db, conversationId, "assistant", "Something went wrong handling that request, and nothing was ordered. Please try again.").catch(() => undefined);
    await emit({ type: "message_completed", conversationId });
    return { assistantText: "Something went wrong handling that request, and nothing was ordered. Please try again." };
  } finally {
    await (session as McpSession | null)?.client.close().catch(() => undefined);
  }
}

export async function listUserConversations(db: Db, userId: string) {
  const rows = await db
    .select()
    .from(conversations)
    .where(eq(conversations.userId, userId))
    .orderBy(desc(conversations.updatedAt))
    .limit(50);
  return rows.map((r) => ({ id: r.id, title: r.title, checkoutState: r.checkoutState, createdAt: r.createdAt, updatedAt: r.updatedAt }));
}

export async function getConversationDetail(db: Db, userId: string, id: string) {
  const conv = await loadConversation(db, userId, id);
  const msgs = await db
    .select()
    .from(conversationMessages)
    .where(eq(conversationMessages.conversationId, id))
    .orderBy(asc(conversationMessages.createdAt));
  const state = parseState(conv);
  return {
    conversation: { id: conv.id, title: conv.title, checkoutState: conv.checkoutState, createdAt: conv.createdAt, updatedAt: conv.updatedAt },
    messages: msgs.map((m) => ({ id: m.id, role: m.role, content: m.content, createdAt: m.createdAt })),
    state: {
      ...state,
      requestBudgetPaise: conv.requestBudgetPaise,
      pendingExpiresAt: conv.pendingConfirmationExpiresAt,
      pendingRequiresHighValue: conv.pendingRequiresHighValue,
    },
  };
}
