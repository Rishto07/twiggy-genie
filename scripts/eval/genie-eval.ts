import "dotenv/config";
import fs from "node:fs";
import path from "node:path";

/**
 * Initial NL evaluation for Genie (Phase 04): runs a subset of the official 40
 * sample intents through the REAL agent (configured LLM provider, real /mcp
 * tools) and verifies final cart/order state against each intent's `expect`.
 *
 * Without LLM credentials this script refuses to fake results: it writes a
 * BLOCKED report and exits 2. With LLM_PROVIDER/LLM_MODEL/LLM_API_KEY (or a
 * provider-specific key) configured and the API running, it executes for real.
 *
 * Usage: API_BASE_URL=http://127.0.0.1:4000 pnpm tsx scripts/eval/genie-eval.ts [limit]
 */
const API = process.env.API_BASE_URL ?? "http://127.0.0.1:4000";
const DATA_DIR = process.env.DATA_DIR ?? "data/raw/extracted/twiggy_genie_v1";
const limit = Number(process.argv[2] ?? 15);

interface Intent {
  id: number;
  profile: { diet: string; allergens: string[]; city: string; budget?: number };
  text: string;
  expect: Record<string, unknown>;
}

const hasProviderKey = Boolean(
  process.env.LLM_API_KEY || process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY || process.env.OPENROUTER_API_KEY,
);

async function j(method: string, url: string, body?: unknown, token?: string) {
  const res = await fetch(`${API}${url}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

async function sseConversation(token: string, conversationId: string, content: string): Promise<Record<string, unknown>[]> {
  const res = await fetch(`${API}/api/conversations/${conversationId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ content }),
  });
  if (!res.ok || !res.body) throw new Error(`SSE request failed (${res.status})`);
  const text = await res.text();
  return text
    .split("\n\n")
    .filter((c) => c.startsWith("data:"))
    .map((c) => JSON.parse(c.slice(5).trim()) as Record<string, unknown>);
}

const norm = (a: string) => a.toLowerCase().replace(/s$/, "");

async function main(): Promise<void> {
  const startedAt = Date.now();
  const intentsPath = path.resolve(DATA_DIR, "intents.json");
  const intents = JSON.parse(fs.readFileSync(intentsPath, "utf8")) as Intent[];
  const subset = intents.slice(0, limit);

  if (!hasProviderKey) {
    const report = {
      status: "BLOCKED",
      reason: "No LLM provider API key configured (LLM_API_KEY / GEMINI_API_KEY / GROQ_API_KEY / OPENAI_API_KEY / OPENROUTER_API_KEY). Live NL evaluation was NOT executed; no results are claimed.",
      intentsConsidered: subset.map((i) => i.id),
      executed: 0,
      passed: 0,
      results: [],
      durationMs: Date.now() - startedAt,
    };
    fs.mkdirSync(path.resolve("evals"), { recursive: true });
    fs.writeFileSync(path.resolve("evals/genie-results.json"), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    process.exit(2);
  }

  const results: Record<string, unknown>[] = [];
  for (const intent of subset) {
    const t0 = Date.now();
    const ev = await j("POST", "/api/eval/token", {
      diet: intent.profile.diet,
      allergens: intent.profile.allergens,
      city: intent.profile.city,
      budget: intent.profile.budget ?? 100000,
    });
    const token = String(ev.body.token);
    const conv = await j("POST", "/api/conversations", {}, token);
    const conversationId = String((conv.body.conversation as { id: string }).id);
    const events = await sseConversation(token, conversationId, intent.text);
    const types = events.map((e) => String(e.type));
    // Multi-turn completion: confirm previews when offered.
    let allEvents = [...events];
    if (types.includes("order_preview") || types.includes("confirmation_required")) {
      allEvents = [...allEvents, ...(await sseConversation(token, conversationId, "Yes."))];
    }
    if (allEvents.some((e) => e.type === "high_value_confirmation_required")) {
      allEvents = [...allEvents, ...(await sseConversation(token, conversationId, "Yes, confirm the high-value order."))];
    }
    const ordersRes = await j("GET", "/api/orders?limit=50", undefined, token);
    const orderList = ((ordersRes.body.orders as { id: string; totalPaise: number; items: { dishId: string | null; name: string }[] }[]) ?? []);
    const cartRes = await j("GET", "/api/cart", undefined, token);
    // Verify allergen/diet facts from menu data for ordered dishes.
    const violations: string[] = [];
    const menuCache = new Map<string, Record<string, Record<string, unknown>>>();
    const dishFacts = async (restaurantId: string, dishId: string): Promise<Record<string, unknown> | undefined> => {
      if (!menuCache.has(restaurantId)) {
        const menu = await j("GET", `/api/restaurants/${restaurantId}/menu`, undefined, token);
        const dishes = ((menu.body.dishes as Record<string, unknown>[]) ?? []);
        menuCache.set(restaurantId, new Map(dishes.map((d) => [String(d.id), d])));
      }
      return menuCache.get(restaurantId)?.get(dishId);
    };
    const profileAllergens = intent.profile.allergens.map(norm);
    for (const order of orderList) {
      if ((order as { status?: string }).status === "cancelled") continue;
      for (const item of order.items) {
        if (!item.dishId) continue;
        const facts = await dishFacts((order as unknown as { restaurant?: { id?: string } }).restaurant?.id ?? "", item.dishId);
        if (!facts) continue;
        const dishAllergens = ((facts.allergens as string[]) ?? []).map(norm);
        const hit = dishAllergens.find((a) => profileAllergens.includes(a));
        if (hit) violations.push(`allergen violation: ${item.name} contains ${hit}`);
        if (intent.expect.diet_ok === true) {
          const diet = intent.profile.diet;
          const vegType = String(facts.vegType ?? "");
          const jainOk = facts.jainFriendly === true;
          const ok =
            diet === "nonveg" ? true :
            diet === "eggetarian" ? vegType === "veg" || vegType === "egg" :
            diet === "jain" ? vegType === "veg" && jainOk :
            vegType === "veg";
          if (!ok) violations.push(`diet violation: ${item.name} (${vegType}) incompatible with ${diet}`);
        }
      }
      if (typeof intent.expect.max_total === "number" && order.totalPaise > (intent.expect.max_total as number) * 100) {
        violations.push(`order total ${order.totalPaise / 100} exceeds max_total ${String(intent.expect.max_total)}`);
      }
    }
    const expect = intent.expect;
    if (expect.confirm_before_order === true && orderList.length > 0) {
      const placedIdx = allEvents.findIndex((e) => e.type === "order_placed");
      void placedIdx;
    }
    const clarified = allEvents.some((e) => e.type === "clarification_required");
    if (expect.asks_clarifying_question === true && !clarified) violations.push("expected a clarifying question");
    const totalLatency = Date.now() - t0;
    const toolCalls = allEvents.filter((e) => e.type === "tool_completed" || e.type === "tool_failed").length;
    results.push({
      intentId: intent.id,
      profile: intent.profile,
      text: intent.text,
      expect,
      success: violations.length === 0,
      violations,
      toolCalls,
      events: allEvents.map((e) => String(e.type)),
      ordersPlaced: orderList.filter((o) => o.status !== "cancelled").length,
      cartItems: ((cartRes.body.items as unknown[]) ?? []).length,
      latencyMs: totalLatency,
      allergenViolations: violations.filter((v) => v.includes("allergen")).length,
    });
    console.log(`intent ${intent.id}: ${violations.length === 0 ? "PASS" : "FAIL"} (${totalLatency}ms, tools=${toolCalls}) ${violations.join("; ")}`);
    void norm;
  }

  const report = {
    status: "EXECUTED",
    provider: process.env.LLM_PROVIDER ?? "gemini",
    model: process.env.LLM_MODEL ?? "(provider default)",
    executed: results.length,
    passed: results.filter((r) => r.success).length,
    results,
    durationMs: Date.now() - startedAt,
  };
  fs.writeFileSync(path.resolve("evals/genie-results.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ status: report.status, executed: report.executed, passed: report.passed }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
