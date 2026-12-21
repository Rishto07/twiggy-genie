import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

/**
 * Reusable user-scoped MCP client (Phase 04 Genie will use this — it must go
 * through the real /mcp endpoint, never call commerce services directly).
 * Tool-call metadata callbacks receive only sanitized fields: tool name,
 * outcome and duration — never arguments (which may carry confirmations) or tokens.
 */
export interface SanitizedToolCallMeta {
  tool: string;
  ok: boolean;
  errorCode?: string;
  durationMs: number;
}

export class McpToolError extends Error {
  constructor(
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = "McpToolError";
  }
}

export class TwiggyMcpClient {
  private client: Client | null = null;
  private transport: StreamableHTTPClientTransport | null = null;

  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    private readonly onToolCall?: (meta: SanitizedToolCallMeta) => void,
  ) {}

  async connect(): Promise<{ serverInfo: { name: string; version: string }; protocolVersion: string }> {
    const url = new URL(this.baseUrl.endsWith("/mcp") ? this.baseUrl : `${this.baseUrl.replace(/\/$/, "")}/mcp`);
    this.transport = new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { Authorization: `Bearer ${this.token}` } },
    });
    this.client = new Client({ name: "twiggy-genie-client", version: "0.2.0" });
    await this.client.connect(this.transport);
    const info = this.client.getServerVersion() ?? { name: "unknown", version: "unknown" };
    return { serverInfo: info, protocolVersion: this.client.getServerVersion() ? this.protocolVersion() : "unknown" };
  }

  private protocolVersion(): string {
    // The SDK negotiates during connect(); expose via transport session info when available.
    return (this.transport as unknown as { protocolVersion?: string } | null)?.protocolVersion ?? "negotiated";
  }

  async listTools() {
    if (!this.client) throw new Error("Not connected");
    return this.client.listTools();
  }

  async callTool<T = Record<string, unknown>>(name: string, args: Record<string, unknown> = {}, timeoutMs = 30_000): Promise<T> {
    if (!this.client) throw new Error("Not connected");
    const started = Date.now();
    try {
      const result = await this.client.callTool({ name, arguments: args }, undefined, { timeout: timeoutMs });
      const structured = (result.structuredContent ?? {}) as Record<string, unknown>;
      if (result.isError) {
        // Server puts machine-readable errors in text content (see server fail()).
        let parsed: { error?: { code?: string; message?: string; details?: unknown } } = {};
        const content = Array.isArray(result.content) ? result.content : [];
        const text = content.find((c): c is { type: "text"; text: string } => c.type === "text")?.text;
        if (text) {
          try {
            parsed = JSON.parse(text) as typeof parsed;
          } catch {
            parsed = {};
          }
        }
        const err = parsed.error ?? (structured.error as typeof parsed.error) ?? {};
        this.onToolCall?.({ tool: name, ok: false, errorCode: err.code ?? "TOOL_ERROR", durationMs: Date.now() - started });
        const fallbackMessage = text && text.length <= 500 ? text : "Tool call failed";
        throw new McpToolError(err.code ?? "TOOL_ERROR", err.message ?? fallbackMessage, err.details);
      }
      this.onToolCall?.({ tool: name, ok: true, durationMs: Date.now() - started });
      return structured as T;
    } catch (error) {
      if (error instanceof McpToolError) throw error;
      this.onToolCall?.({ tool: name, ok: false, errorCode: "TRANSPORT_ERROR", durationMs: Date.now() - started });
      throw error;
    }
  }

  async close(): Promise<void> {
    await this.client?.close().catch(() => undefined);
    await this.transport?.close().catch(() => undefined);
    this.client = null;
    this.transport = null;
  }
}
