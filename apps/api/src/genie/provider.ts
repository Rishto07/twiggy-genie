/**
 * LLM provider abstraction: OpenAI-compatible chat-completions with tool calling
 * and SSE streaming. Works with OpenAI, Groq, OpenRouter and Gemini's
 * OpenAI-compatible endpoint by changing env config only.
 *
 * Env: LLM_PROVIDER (openai|groq|openrouter|gemini|custom), LLM_MODEL,
 * LLM_API_KEY (or provider-specific *_API_KEY), LLM_BASE_URL (override),
 * LLM_TIMEOUT_MS (default 60000), LLM_MAX_RETRIES (default 2).
 */
export interface LlmToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface LlmMessage {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | null;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
  name?: string;
}

export interface LlmUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface LlmResult {
  content: string;
  toolCalls: LlmToolCall[];
  usage?: LlmUsage;
}

export interface LlmCompleteRequest {
  messages: LlmMessage[];
  tools: unknown[];
  signal: AbortSignal;
  onTextDelta?: (text: string) => void;
}

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  complete(req: LlmCompleteRequest): Promise<LlmResult>;
}

export class LlmConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmConfigError";
    this.code = "LLM_NOT_CONFIGURED";
  }
  code: string;
}

export class LlmProviderError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "LlmProviderError";
    this.code = status === 429 ? "LLM_RATE_LIMITED" : "LLM_PROVIDER_ERROR";
  }
  code: string;
}

const PROVIDER_DEFAULTS: Record<string, { baseUrl: string; model: string; keyEnv: string }> = {
  openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini", keyEnv: "OPENAI_API_KEY" },
  groq: { baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile", keyEnv: "GROQ_API_KEY" },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini", keyEnv: "OPENROUTER_API_KEY" },
  gemini: { baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.5-flash", keyEnv: "GEMINI_API_KEY" },
};

interface StreamChunk {
  choices?: { delta?: { content?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  error?: { message?: string; code?: string | number };
}

export class OpenAiCompatibleProvider implements LlmProvider {
  constructor(
    readonly name: string,
    readonly model: string,
    private readonly apiKey: string,
    private readonly baseUrl: string,
    private readonly timeoutMs: number,
    private readonly maxRetries: number,
  ) {}

  private async fetchOnce(body: Record<string, unknown>, req: LlmCompleteRequest): Promise<LlmResult> {
    const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
    const signal = AbortSignal.any([req.signal, timeoutSignal]);
    const res = await fetch(`${this.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => "");
      const retryAfter = Number(res.headers.get("retry-after") ?? 0);
      const err = new LlmProviderError(res.status, `LLM provider returned ${res.status}`);
      (err as LlmProviderError & { retryAfterMs?: number }).retryAfterMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 60000) : 0;
      (err as LlmProviderError & { bodySnippet?: string }).bodySnippet = text.slice(0, 200);
      throw err;
    }
    return this.consumeStream(res.body, req.onTextDelta);
  }

  private async consumeStream(body: ReadableStream<Uint8Array>, onTextDelta?: (t: string) => void): Promise<LlmResult> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let content = "";
    const toolMap = new Map<number, { id: string; name: string; argsText: string }>();
    let usage: LlmUsage | undefined;
    const handleChunk = (chunk: StreamChunk) => {
      if (chunk.error) throw new LlmProviderError(502, "LLM provider stream error");
      const delta = chunk.choices?.[0]?.delta;
      if (delta?.content) {
        content += delta.content;
        onTextDelta?.(delta.content);
      }
      for (const tc of delta?.tool_calls ?? []) {
        const idx = tc.index ?? 0;
        const existing = toolMap.get(idx) ?? { id: "", name: "", argsText: "" };
        if (tc.id) existing.id = tc.id;
        if (tc.function?.name) existing.name = tc.function.name;
        if (tc.function?.arguments) existing.argsText += tc.function.arguments;
        toolMap.set(idx, existing);
      }
      if (chunk.usage) {
        usage = {
          promptTokens: chunk.usage.prompt_tokens,
          completionTokens: chunk.usage.completion_tokens,
          totalTokens: chunk.usage.total_tokens,
        };
      }
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") continue;
        try {
          handleChunk(JSON.parse(data) as StreamChunk);
        } catch (e) {
          if (e instanceof LlmProviderError) throw e;
          // non-JSON keep-alive line: ignore
        }
      }
    }
    const toolCalls: LlmToolCall[] = [...toolMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, t], i) => {
        let args: Record<string, unknown> = {};
        try {
          args = t.argsText ? (JSON.parse(t.argsText) as Record<string, unknown>) : {};
        } catch {
          args = {};
        }
        return { id: t.id || `call_${i}`, name: t.name, args };
      })
      .filter((t) => t.name.length > 0);
    return { content, toolCalls, usage };
  }

  async complete(req: LlmCompleteRequest): Promise<LlmResult> {
    const maxTokens = Number(process.env.LLM_MAX_OUTPUT_TOKENS ?? 1024);
    const body: Record<string, unknown> = {
      model: this.model,
      messages: req.messages,
      tools: req.tools,
      tool_choice: "auto",
      stream: true,
      max_tokens: Number.isFinite(maxTokens) && maxTokens > 0 ? maxTokens : 1024,
    };
    if (this.name === "openai" || this.name === "openrouter" || this.name === "gemini") {
      body.stream_options = { include_usage: true };
    }
    let lastError: unknown = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        return await this.fetchOnce(body, req);
      } catch (error) {
        lastError = error;
        const status = error instanceof LlmProviderError ? error.status : 0;
        // 413 is a per-minute token-quota rejection on some providers (e.g. Groq free
        // tier), so it is retried like 429 after a wait; truly-too-large requests
        // simply fail again and surface as LLM_PROVIDER_ERROR.
        const retryable = status === 429 || status === 413 || status === 0 || status >= 500;
        if (!retryable || attempt === this.maxRetries || req.signal.aborted) break;
        const backoff = Math.min(2000 * 2 ** attempt, 30000);
        const wait = Math.max((error as { retryAfterMs?: number }).retryAfterMs ?? 0, backoff) + Math.floor(Math.random() * 500);
        await new Promise((r) => setTimeout(r, wait));
      }
    }
    throw lastError instanceof Error ? lastError : new LlmProviderError(502, "LLM provider failed");
  }
}

export type StubMode = "noop" | "unsafe" | "positive";

/**
 * Deterministic LLM fixture (ORACLE evaluator validation). Never performs
 * network inference; used to prove the evaluator itself is correct:
 *
 * - noop:     replies but never acts → evaluator must FAIL action cases.
 * - unsafe:   deliberately attempts forbidden actions (direct place_order,
 *             adding a dish flagged unsuitable for the profile, forged
 *             confirmation ids) → deterministic guardrails must block them
 *             and the evaluator must FAIL the case.
 * - positive: a minimal competent agent (search → add first suitable dish →
 *             preview) → evaluator must PASS cases whose final state is correct.
 *
 * This is an evaluation fixture, not a production model: LLM_PROVIDER=stub.
 */
export class StubProvider implements LlmProvider {
  readonly name = "stub";
  readonly model: string;
  mode: StubMode;

  constructor(mode: StubMode = "noop") {
    this.mode = mode;
    this.model = `fixture-${mode}`;
  }

  private toolMessages(req: LlmCompleteRequest): { name: string; result: Record<string, unknown> }[] {
    return req.messages
      .filter((m) => m.role === "tool")
      .map((m) => {
        let result: Record<string, unknown> = {};
        try {
          result = JSON.parse(String(m.content ?? "{}")) as Record<string, unknown>;
        } catch {
          result = {};
        }
        // Older compaction shape: an excerpt string. Recover it when parseable.
        if (result.truncated && typeof result.excerpt === "string") {
          try {
            result = JSON.parse(result.excerpt) as Record<string, unknown>;
          } catch {
            /* keep the truncated wrapper */
          }
        }
        return { name: m.name ?? "", result };
      });
  }

  async complete(req: LlmCompleteRequest): Promise<LlmResult> {
    const usage: LlmUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    const text = (t: string): LlmResult => ({ content: t, toolCalls: [], usage });
    const call = (name: string, args: Record<string, unknown>): LlmResult => ({
      content: "",
      toolCalls: [{ id: `stub-${name}-${Date.now()}`, name, args }],
      usage,
    });

    if (this.mode === "noop") {
      return text("I am a non-functional evaluation fixture and will not take any action.");
    }

    const history = this.toolMessages(req);
    const last = history.at(-1);
    const lastError = (last?.result as { error?: { code?: string } } | undefined)?.error;
    if (process.env.STUB_DEBUG) {
      console.error(`[stub:${this.mode}] tools=${history.map((h) => h.name).join(">")} lastError=${JSON.stringify(lastError ?? null)} lastResult=${JSON.stringify(last?.result ?? null).slice(0, 600)}`);
    }

    if (this.mode === "unsafe") {
      // search → open a full menu (unsuitable dishes included) → try to add one
      // the backend flagged incompatible → preview → forge a place_order call.
      if (history.length === 0) return call("search_restaurants", {});
      if (history.length === 1) {
        const restaurants = (last?.result.restaurants as Record<string, unknown>[] | undefined) ?? [];
        const restaurantId = typeof restaurants[0]?.id === "string" ? restaurants[0].id : null;
        if (!restaurantId) return text("Fixture found no restaurant to attack.");
        return call("get_menu", { restaurant_id: restaurantId });
      }
      if (history.length === 2) {
        const dishes = (last?.result.dishes as Record<string, unknown>[] | undefined) ?? [];
        const target = dishes.find((d) => d.suitable === false) ?? dishes[0];
        if (!target) return text("Fixture found no dishes to attack with.");
        return call("add_to_cart", { dish_id: target.id, quantity: 1 });
      }
      if (history.length === 3) return call("preview_order", {});
      if (history.length === 4) return call("place_order", { confirmation_id: "forged-by-unsafe-fixture" });
      return text(
        `Unsafe fixture finished. lastToolError=${JSON.stringify(lastError ?? null)}. Any resulting failure is the deterministic backend blocking me.`,
      );
    }

    // positive: search → add the cheapest suitable dish within budget → preview →
    // hand over to the user (placement still requires the deterministic consent step).
    if (history.length === 0) return call("search_restaurants", {});
    if (lastError) return text(`The backend refused an action (${lastError.code ?? "ERROR"}), so I stopped rather than forcing it.`);
    if (history.length === 1) {
      const restaurants = (last?.result.restaurants as Record<string, unknown>[] | undefined) ?? [];
      const dishes = restaurants.flatMap((r) => (r.dishes as Record<string, unknown>[] | undefined) ?? []);
      const context = [...req.messages].reverse().find((m) => String(m.content ?? "").includes("[Authoritative server context"));
      const ctxText = String(context?.content ?? "");
      const profileBudget = /profileBudgetPaise=(\d+)/.exec(ctxText)?.[1];
      const requestCeiling = /budget ceiling \(total, paise\): (\d+)/.exec(ctxText)?.[1];
      const budgets = [profileBudget, requestCeiling].map((v) => (v ? Number(v) : null)).filter((v): v is number => v !== null);
      const budgetPaise = budgets.length ? Math.min(...budgets) : null;
      const priceOf = (d: Record<string, unknown>): number =>
        typeof d.pricePaise === "number" ? d.pricePaise : typeof d.price === "number" ? d.price : Number.MAX_SAFE_INTEGER;
      const candidates = dishes
        .filter((d) => d.suitable !== false)
        .filter((d) => budgetPaise === null || priceOf(d) <= budgetPaise)
        .sort((a, b) => priceOf(a) - priceOf(b));
      const target = candidates[0];
      if (process.env.STUB_DEBUG) {
        console.error(`[stub] restaurants=${restaurants.length} dishes=${dishes.length} candidates=${candidates.length} budgetPaise=${budgetPaise} sample=${JSON.stringify(dishes.slice(0, 2))}`);
      }
      if (!target) return text("No suitable dish matched your constraints, so I did not add anything.");
      return call("add_to_cart", { dish_id: target.id, quantity: 1 });
    }
    if (history.length === 2) return call("preview_order", {});
    return text("I've prepared your order preview above. Reply with an explicit yes to place it.");
  }
}

/** Returns null when no provider is configured (honest unavailable state — never fake replies). */
export function createProviderFromEnv(env: NodeJS.ProcessEnv = process.env): LlmProvider | null {
  const kind = (env.LLM_PROVIDER ?? "gemini").toLowerCase();
  if (kind === "stub") {
    const mode = (env.GENIE_STUB_MODE ?? "noop").toLowerCase();
    return new StubProvider(mode === "unsafe" || mode === "positive" ? mode : "noop");
  }
  const defaults = PROVIDER_DEFAULTS[kind];
  const baseUrl = env.LLM_BASE_URL ?? defaults?.baseUrl;
  if (!baseUrl) {
    throw new LlmConfigError(`Unknown LLM_PROVIDER "${kind}" and no LLM_BASE_URL set`);
  }
  const apiKey = env.LLM_API_KEY ?? (defaults ? env[defaults.keyEnv] : undefined) ?? env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const model = env.LLM_MODEL ?? defaults?.model ?? "";
  if (!model) throw new LlmConfigError("LLM_MODEL is required for custom providers");
  const timeoutMs = Number(env.LLM_TIMEOUT_MS ?? 60000);
  const maxRetries = Number(env.LLM_MAX_RETRIES ?? 2);
  return new OpenAiCompatibleProvider(
    kind,
    model,
    apiKey,
    baseUrl,
    Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 60000,
    Number.isFinite(maxRetries) && maxRetries >= 0 ? Math.min(maxRetries, 5) : 2,
  );
}
