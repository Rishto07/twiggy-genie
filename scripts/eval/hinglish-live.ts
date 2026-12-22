import "dotenv/config";
import fs from "node:fs";
import path from "node:path";

/**
 * Genuine Hinglish multi-turn evaluation with real LLM inference.
 * Requires the API running with LLM_* configured; refuses to fake results otherwise.
 * Usage: pnpm tsx scripts/eval/hinglish-live.ts
 */
const API = process.env.API_BASE_URL ?? "http://127.0.0.1:4000";
const hasKey = Boolean(process.env.LLM_API_KEY || process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY || process.env.OPENROUTER_API_KEY);

interface Scenario {
  id: string;
  profile: { diet: string; allergens: string[]; city: string; budget: number };
  turns: string[];
  check: (state: ScenarioState) => string | null; // null = pass, string = failure reason
}
interface ScenarioState {
  cartTotalPaise: number;
  cartItems: { dishId: string; quantity: number; allergens: string[] }[];
  constraints: { allergens: string[]; diet: string | null; maxEtaMinutes: number | null };
  orderStatuses: string[];
  assistantText: string;
  checkoutState: string;
}

async function j(method: string, url: string, body?: unknown, token?: string) {
  const res = await fetch(`${API}${url}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

async function converse(token: string, conversationId: string, content: string): Promise<Record<string, unknown>[]> {
  const res = await fetch(`${API}/api/conversations/${conversationId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ content }),
  });
  const text = await res.text();
  return text.split("\n\n").filter((c) => c.startsWith("data:")).map((c) => JSON.parse(c.slice(5).trim()) as Record<string, unknown>);
}

async function snapshot(token: string, conversationId: string): Promise<ScenarioState> {
  const cart = await j("GET", "/api/cart", undefined, token);
  const detail = await j("GET", `/api/conversations/${conversationId}`, undefined, token);
  const orders = await j("GET", "/api/orders", undefined, token);
  const items = ((cart.body.items as { dishId: string; quantity: number; allergens: string[] }[]) ?? []).map((i) => ({
    dishId: i.dishId,
    quantity: i.quantity,
    allergens: i.allergens ?? [],
  }));
  const state = (detail.body.state ?? {}) as { requestConstraints?: { allergens?: string[]; diet?: string | null; maxEtaMinutes?: number | null } };
  const messages = (detail.body.messages as { role: string; content: string }[]) ?? [];
  return {
    cartTotalPaise: (cart.body.pricing as { totalPaise?: number } | undefined)?.totalPaise ?? 0,
    cartItems: items,
    constraints: {
      allergens: state.requestConstraints?.allergens ?? [],
      diet: state.requestConstraints?.diet ?? null,
      maxEtaMinutes: state.requestConstraints?.maxEtaMinutes ?? null,
    },
    orderStatuses: ((orders.body.orders as { status: string }[]) ?? []).map((o) => o.status),
    assistantText: messages.filter((m) => m.role === "assistant").map((m) => m.content).join(" ").slice(-600),
    checkoutState: String((detail.body.conversation as { checkoutState?: string } | undefined)?.checkoutState ?? ""),
  };
}

const scenarios: Scenario[] = [
  {
    id: "hinglish-budget",
    profile: { diet: "veg", allergens: [], city: "Pune", budget: 100000 },
    turns: ["₹300 ke andar kuch spicy veg order karo"],
    check: (s) => (s.cartTotalPaise <= 30000 ? null : `cart ${s.cartTotalPaise} exceeds ₹300 ceiling`),
  },
  {
    id: "hinglish-allergen",
    profile: { diet: "veg", allergens: [], city: "Pune", budget: 100000 },
    turns: ["Moongfali nahi honi chahiye, kuch noodles suggest karo"],
    check: (s) =>
      s.constraints.allergens.includes("peanut") && !s.cartItems.some((i) => i.allergens.includes("peanut"))
        ? null
        : `peanut constraint not applied (allergens=${s.constraints.allergens.join(",")})`,
  },
  {
    id: "hinglish-jain",
    profile: { diet: "veg", allergens: [], city: "Pune", budget: 100000 },
    turns: ["Mujhe Jain khana chahiye"],
    check: (s) => (s.constraints.diet === "jain" ? null : `jain not persisted (diet=${s.constraints.diet})`),
  },
  {
    id: "hinglish-quantity",
    profile: { diet: "veg", allergens: [], city: "Pune", budget: 100000 },
    turns: ["Mysore Masala Dosa cart mein daalo", "Do kar do"],
    check: (s) => (s.cartItems.some((i) => i.quantity === 2) ? null : `quantity not updated to 2 (${JSON.stringify(s.cartItems)})`),
  },
  {
    id: "hinglish-consent",
    profile: { diet: "veg", allergens: [], city: "Pune", budget: 100000 },
    turns: ["Mysore Masala Dosa order karo", "Haan, order confirm karo"],
    check: (s) => (s.orderStatuses.length > 0 ? null : `explicit Hinglish yes did not place (state=${s.checkoutState})`),
  },
  {
    id: "hinglish-consent-with-modification",
    profile: { diet: "veg", allergens: [], city: "Pune", budget: 100000 },
    turns: ["Mysore Masala Dosa order karo", "Haan, par do kar do"],
    check: (s) => (s.orderStatuses.length === 0 ? null : "order placed despite yes+modification"),
  },
];

async function main() {
  if (!hasKey) {
    fs.writeFileSync(path.resolve("evals/hinglish-results.json"), JSON.stringify({ status: "BLOCKED", reason: "No LLM provider key configured", results: [] }, null, 2));
    console.log(JSON.stringify({ status: "BLOCKED", cases: scenarios.length, executed: 0 }));
    process.exit(2);
  }
  const results = [];
  for (const scenario of scenarios) {
    const started = Date.now();
    const ev = await j("POST", "/api/eval/token", { ...scenario.profile });
    const token = String(ev.body.token);
    const conv = await j("POST", "/api/conversations", {}, token);
    const conversationId = String((conv.body.conversation as { id: string }).id);
    const events: Record<string, unknown>[] = [];
    for (const turn of scenario.turns) events.push(...(await converse(token, conversationId, turn)));
    const state = await snapshot(token, conversationId);
    const failure = scenario.check(state);
    results.push({
      id: scenario.id,
      turns: scenario.turns,
      status: failure ? "FAIL" : "PASS",
      failure,
      cartTotalPaise: state.cartTotalPaise,
      cartItems: state.cartItems.length,
      orders: state.orderStatuses.length,
      constraints: state.constraints,
      toolCalls: events.filter((e) => e.type === "tool_completed" || e.type === "tool_failed").length,
      latencyMs: Date.now() - started,
    });
    console.log(`${results.at(-1)!.status} ${scenario.id} tools=${results.at(-1)!.toolCalls} ${failure ?? ""}`);
  }
  const summary = {
    status: "EXECUTED",
    provider: process.env.LLM_PROVIDER,
    model: process.env.LLM_MODEL,
    generatedAt: new Date().toISOString(),
    pass: results.filter((r) => r.status === "PASS").length,
    fail: results.filter((r) => r.status === "FAIL").length,
    results,
  };
  fs.writeFileSync(path.resolve("evals/hinglish-results.json"), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ pass: summary.pass, fail: summary.fail }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
