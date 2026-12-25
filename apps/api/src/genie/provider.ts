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
  /** Provider-specific metadata (e.g. Gemini extra_content.google.thought_signature). Server-internal only — never sent to browser. */
  extra_content?: Record<string, unknown>;
}

export interface LlmMessage {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | null;
  tool_calls?: {
    id: string;
    type: "function";
    function: { name: string; arguments: string };
    extra_content?: Record<string, unknown>;
  }[];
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
  choices?: {
    delta?: {
      content?: string | null;
      tool_calls?: {
        index?: number;
        id?: string;
        function?: { name?: string; arguments?: string };
        extra_content?: Record<string, unknown>;
      }[];
    };
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  error?: { message?: string; code?: string | number };
}

/** Sanitize provider HTTP error bodies for server-side logs (never sent to browsers). */
export function sanitizeProviderErrorBody(text: string): string {
  return text
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1[REDACTED]")
    .replace(/(AIza|gsk_|sk-)[A-Za-z0-9_-]+/g, "$1[REDACTED]")
    .replace(/(api[_-]?key|token|secret)=([^\s&'"]+)/gi, "$1=[REDACTED]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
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
      const sanitized = sanitizeProviderErrorBody(text);
      console.warn(`[llm:${this.name}] HTTP ${res.status}${sanitized ? ` — ${sanitized}` : ""}`);
      const retryAfter = Number(res.headers.get("retry-after") ?? 0);
      const err = new LlmProviderError(res.status, `LLM provider returned ${res.status}`);
      (err as LlmProviderError & { retryAfterMs?: number }).retryAfterMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 60000) : 0;
      (err as LlmProviderError & { bodySnippet?: string }).bodySnippet = sanitized.slice(0, 200);
      throw err;
    }
    return this.consumeStream(res.body, req.onTextDelta);
  }

  private async consumeStream(body: ReadableStream<Uint8Array>, onTextDelta?: (t: string) => void): Promise<LlmResult> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let content = "";
    const toolMap = new Map<
      number,
      { id: string; name: string; argsText: string; extra_content?: Record<string, unknown> }
    >();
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
        if (tc.extra_content !== undefined) {
          existing.extra_content = existing.extra_content
            ? { ...existing.extra_content, ...tc.extra_content }
            : tc.extra_content;
        }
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
        return {
          id: t.id || `call_${i}`,
          name: t.name,
          args,
          ...(t.extra_content !== undefined ? { extra_content: t.extra_content } : {}),
        };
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
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, wait);
          req.signal.addEventListener("abort", () => {
            clearTimeout(timer);
            resolve();
          }, { once: true });
        });
      }
    }
    throw lastError instanceof Error ? lastError : new LlmProviderError(502, "LLM provider failed");
  }
}

/** Returns null when no provider is configured (honest unavailable state — never fake replies). */
export function createProviderFromEnv(env: NodeJS.ProcessEnv = process.env): LlmProvider | null {
  const kind = (env.LLM_PROVIDER ?? "gemini").toLowerCase();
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
