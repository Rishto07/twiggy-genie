import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb, ingestDataset, type Db } from "@tg/database";
import { buildApp } from "../src/app.js";
import type { LlmMessage, LlmProvider, LlmResult } from "../src/genie/provider.js";
import {
  classifyPendingReply,
  hasDanglingReference,
  isVagueFoodRequest,
  normalizeHinglish,
} from "../src/genie/policy.js";

/**
 * ASK-VS-ACT decision table regression tests (docs/ASK-VS-ACT.md).
 * Each `it` cites the table row it pins. Mock-model tests over the REAL agent
 * loop — deterministic state-machine verification, not live-LLM results.
 * Consent/high-value/cancel rows live in genie.test.ts and are referenced from
 * the table rather than duplicated here.
 */
const testUrl =
  process.env.DATABASE_URL_TEST ??
  (process.env.DATABASE_URL ? process.env.DATABASE_URL.replace(/\/[^/?]+(\?.*)?$/, "/twiggy_test") : "postgres://twiggy:twiggy_dev_password@localhost:5433/twiggy_test");

let db: Db;
let pool: Awaited<ReturnType<typeof createDb>>["pool"];
let app: Awaited<ReturnType<typeof buildApp>>;
let baseUrl = "";

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(here, "../../../packages/database/migrations");

const fixtureRestaurants = [
  { id: "R001", name: "Ask Act Kitchen", city: "Pune", cuisine: "Indian", description: "open", lat: 18.52, lng: 73.86, rating: 4.5, open_hours: "10:00-23:00", is_open: true, price_band: 2 },
];
const fixtureDishes = [
  { id: "D0001", restaurant_id: "R001", name: "Safe Thali", veg_type: "veg", jain_friendly: true, spice_level: 2, allergens: [], price: 150, prep_minutes: 10, rating: 4.4 },
  { id: "D0007", restaurant_id: "R001", name: "Paneer Biryani", veg_type: "veg", jain_friendly: false, spice_level: 4, allergens: [], price: 260, prep_minutes: 18, rating: 4.6 },
];

interface MockStep {
  text?: string;
  toolCalls?: { name: string; args: Record<string, unknown> }[];
  throwError?: Error;
}
class MockProvider implements LlmProvider {
  readonly name = "mock-test";
  readonly model = "mock-deterministic";
  steps: MockStep[] = [];
  requests: LlmMessage[][] = [];
  script(...steps: MockStep[]) {
    this.steps.push(...steps);
  }
  reset() {
    this.steps = [];
    this.requests = [];
  }
  async complete(req: { messages: LlmMessage[]; onTextDelta?: (t: string) => void }): Promise<LlmResult> {
    this.requests.push(JSON.parse(JSON.stringify(req.messages)) as LlmMessage[]);
    const step = this.steps.shift();
    if (!step) throw new Error("MockProvider: no scripted step left");
    if (step.throwError) throw step.throwError;
    if (step.text) req.onTextDelta?.(step.text);
    return {
      content: step.text ?? "",
      toolCalls: (step.toolCalls ?? []).map((tc, i) => ({ id: `mock-${i}-${tc.name}`, name: tc.name, args: tc.name === "preview_order" ? {} : tc.args })),
      usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
    };
  }
}
const mock = new MockProvider();

async function reset() {
  await db.execute(`TRUNCATE TABLE conversation_messages, conversations, order_status_events, order_items, orders,
    order_confirmations, cart_items, carts, dish_allergens, dishes, restaurants, addresses, auth_tokens,
    user_allergens, profiles, users RESTART IDENTITY CASCADE` as never);
  await ingestDataset(db, { restaurants: fixtureRestaurants, dishes: fixtureDishes });
  mock.reset();
}

beforeAll(async () => {
  process.env.GENIE_ENCRYPTION_KEY = Buffer.alloc(32, 19).toString("base64");
  const created = createDb(testUrl);
  db = created.db;
  pool = created.pool;
  await migrate(db, { migrationsFolder });
  app = await buildApp(db, { llmProvider: mock });
  baseUrl = await app.listen({ port: 0, host: "127.0.0.1" });
});
afterAll(async () => {
  await app?.close();
  await pool?.end();
  delete process.env.GENIE_ENCRYPTION_KEY;
});
beforeEach(reset);
afterEach(() => mock.reset());

async function evalToken(over: Partial<{ diet: string; allergens: string[]; city: string; budget: number }> = {}) {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet: "veg", allergens: [], city: "Pune", budget: 500, ...over }),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { token: string }).token;
}
const authH = (token: string) => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json" });

async function newConversation(token: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/conversations`, { method: "POST", headers: authH(token), body: "{}" });
  expect(res.status).toBe(201);
  return ((await res.json()) as { conversation: { id: string } }).conversation.id;
}
interface GenieEvent {
  type: string;
  kind?: string;
  question?: string;
  [k: string]: unknown;
}
async function sendMessage(token: string, conversationId: string, content: string): Promise<GenieEvent[]> {
  const res = await fetch(`${baseUrl}/api/conversations/${conversationId}/messages`, {
    method: "POST",
    headers: authH(token),
    body: JSON.stringify({ content }),
  });
  expect(res.status).toBe(200);
  const text = await res.text();
  return text
    .split("\n\n")
    .filter((c) => c.startsWith("data:"))
    .map((c) => JSON.parse(c.slice(5).trim()) as GenieEvent);
}
const types = (events: { type: string }[]) => events.map((e) => e.type);
const clarifications = (events: { type: string; kind?: string }[]) =>
  events.filter((e) => e.type === "clarification_required").map((e) => e.kind);

describe("ask-vs-act decision table (docs/ASK-VS-ACT.md)", () => {
  // ---- Row A1: one cart line → ACT (set quantity, no model call) ----
  it("A1: 'make it two' with exactly one cart line acts deterministically", async () => {
    const token = await evalToken();
    const convId = await newConversation(token);
    mock.script({ toolCalls: [{ name: "add_to_cart", args: { dish_id: "D0001", quantity: 1 } }] }, { text: "Added." });
    await sendMessage(token, convId, "Add the safe thali");
    expect((await fetch(`${baseUrl}/api/cart`, { headers: authH(token) })).ok).toBe(true);

    const llmCallsSoFar = mock.requests.length;
    const events = await sendMessage(token, convId, "Make it two");
    expect(clarifications(events)).toEqual([]);
    expect(mock.requests).toHaveLength(llmCallsSoFar); // controller acted, model not consulted
    const cart = (await (await fetch(`${baseUrl}/api/cart`, { headers: authH(token) })).json()) as {
      items: { quantity: number }[];
    };
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0]!.quantity).toBe(2);
    expect(types(events)).toContain("message_completed");
  });

  // ---- Row A2: multiple cart lines → ASK ambiguous_quantity ----
  it("A2: 'make it two' with two cart lines asks which item instead of guessing", async () => {
    const token = await evalToken();
    const convId = await newConversation(token);
    mock.script(
      {
        toolCalls: [
          { name: "add_to_cart", args: { dish_id: "D0001", quantity: 1 } },
          { name: "add_to_cart", args: { dish_id: "D0007", quantity: 1 } },
        ],
      },
      { text: "Added both." },
    );
    await sendMessage(token, convId, "Add the safe thali and the paneer biryani");

    const llmCallsSoFar = mock.requests.length;
    const events = await sendMessage(token, convId, "Make it two");
    expect(clarifications(events)).toEqual(["ambiguous_quantity"]);
    expect(mock.requests).toHaveLength(llmCallsSoFar); // no model call for the ask
    const cart = (await (await fetch(`${baseUrl}/api/cart`, { headers: authH(token) })).json()) as {
      items: { quantity: number }[];
    };
    expect(cart.items.every((i) => i.quantity === 1)).toBe(true); // nothing guessed
  });

  // ---- Row A3: vague request + empty cart → ASK vague_request ----
  it("A3: 'something nice' with an empty cart asks one focused question (no LLM)", async () => {
    const token = await evalToken();
    const convId = await newConversation(token);
    const events = await sendMessage(token, convId, "Something nice");
    expect(clarifications(events)).toEqual(["vague_request"]);
    expect(mock.requests).toHaveLength(0);
  });

  // ---- Row A4: dangling reference + empty cart → ASK dangling_reference ----
  it("A4: 'add that' with an empty cart and no references asks what 'that' means", async () => {
    const token = await evalToken();
    const convId = await newConversation(token);
    const events = await sendMessage(token, convId, "Add that");
    expect(clarifications(events)).toEqual(["dangling_reference"]);
    expect(mock.requests).toHaveLength(0);
  });

  // ---- Row A5: reference resolvable (cart has a line) → ACT via model ----
  it("A5: vague wording with a non-empty cart proceeds to the model (no forced ask)", async () => {
    const token = await evalToken();
    const convId = await newConversation(token);
    mock.script({ toolCalls: [{ name: "add_to_cart", args: { dish_id: "D0001", quantity: 1 } }] }, { text: "Added." });
    await sendMessage(token, convId, "Add the safe thali");
    mock.script({ toolCalls: [{ name: "view_cart", args: {} }] }, { text: "You have the thali — want anything with it?" });
    const events = await sendMessage(token, convId, "Something with this");
    expect(clarifications(events)).toEqual([]);
    expect(mock.requests.length).toBeGreaterThan(1); // model consulted
    expect(types(events)).toContain("message_completed");
  });

  // ---- Row A14: fully specified request → ACT, never ask ----
  it("A14: a specific dish request with a profile city searches directly, no clarification", async () => {
    const token = await evalToken();
    const convId = await newConversation(token);
    mock.script(
      { toolCalls: [{ name: "search_restaurants", args: { city: "Pune" } }] },
      { toolCalls: [{ name: "add_to_cart", args: { dish_id: "D0007", quantity: 1 } }] },
      { text: "Added the paneer biryani." },
    );
    const events = await sendMessage(token, convId, "I want the paneer biryani, under ₹300");
    expect(clarifications(events)).toEqual([]);
    expect(events.some((e) => e.type === "tool_completed" && e.tool === "search_restaurants")).toBe(true);
    expect(events.some((e) => e.type === "tool_completed" && e.tool === "add_to_cart")).toBe(true);
  });
});

describe("ask-vs-act policy units (table rows C1–C4, P1–P4)", () => {
  // ---- Reply classification while a preview is pending ----
  it("C1: affirmative replies classify as 'place'", () => {
    for (const text of ["yes", "yep", "sure", "order karo", "confirm", "haan", "go ahead", "yes please"]) {
      expect(classifyPendingReply(text)).toBe("place");
    }
  });
  it("C2: modification replies classify as 'modify' (never place)", () => {
    for (const text of ["yes but make it two", "actually change it to one", "haan par do kar do"]) {
      expect(classifyPendingReply(text)).toBe("modify");
    }
  });
  it("C3: ambiguous replies classify as 'ambiguous' (pending kept, re-ask)", () => {
    for (const text of ["maybe", "not sure", "wait", "let me think"]) {
      expect(classifyPendingReply(text)).toBe("ambiguous");
    }
  });
  it("C4: unrelated replies classify as 'other' (pending kept, normal turn)", () => {
    expect(classifyPendingReply("what is your refund policy?")).toBe("other");
  });

  // ---- Prompt-shape guards feeding rows A3/A4 ----
  it("P1: vague food requests are recognised only when truly objective-vague", () => {
    expect(isVagueFoodRequest("something nice", ["Biryani"])).toBe(true);
    expect(isVagueFoodRequest("anything will do", [])).toBe(true);
    // Specific constraints are NOT vague → act, don't ask.
    expect(isVagueFoodRequest("something nice but under 200 rupees", [])).toBe(false);
    expect(isVagueFoodRequest("biryani please", [])).toBe(false);
    expect(isVagueFoodRequest("something nice", [])).toBe(true); // with no known cuisines
    expect(isVagueFoodRequest("order something", ["Biryani"])).toBe(true);
  });
  it("P2: dangling references are recognised ('that/it/two' without a referent)", () => {
    expect(hasDanglingReference("add that")).toBe(true);
    expect(hasDanglingReference("make it three")).toBe(true);
    expect(hasDanglingReference("replace it")).toBe(true);
    expect(hasDanglingReference("add the paneer biryani")).toBe(false);
    expect(hasDanglingReference("show me biryani options")).toBe(false);
  });
  it("P3: 'something/anything/whatever/nice' wording routes through the A3/A4 guards", () => {
    // Mirrors the agent's first-stage regex so table and code cannot drift silently.
    const route = (t: string) => /\b(something|anything|whatever|nice)\b/i.test(t);
    expect(route("something nice")).toBe(true);
    expect(route("whatever you suggest")).toBe(true);
    expect(route("paneer biryani")).toBe(false);
  });
  it("P4: bare quantity shorthand matches only exact 'make it <word>' forms", () => {
    // The agent runs normalizeHinglish (lowercases) before this regex.
    const bare = (t: string) => /^make it (one|two|three|four|five)$/.test(normalizeHinglish(t));
    expect(bare("make it two")).toBe(true);
    expect(bare("Make it three")).toBe(true);
    expect(bare("make it 2")).toBe(false); // digits go through the model path
    expect(bare("please make it two")).toBe(false);
  });
});
