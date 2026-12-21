import type { FastifyInstance } from "fastify";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Db } from "@tg/database";
import { authenticateBearer } from "../auth.js";
import { createMcpServer } from "./server.js";

const CORS_ALLOW_HEADERS = "Authorization, Content-Type, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID";
const CORS_EXPOSE_HEADERS = "Mcp-Session-Id, MCP-Protocol-Version";

function applyCorsHeaders(raw: { setHeader: (name: string, value: string) => void }, origin: string | undefined, allowedOrigins: string[]): void {
  if (origin && allowedOrigins.includes(origin)) {
    raw.setHeader("Access-Control-Allow-Origin", origin);
    raw.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    raw.setHeader("Access-Control-Allow-Headers", CORS_ALLOW_HEADERS);
    raw.setHeader("Access-Control-Expose-Headers", CORS_EXPOSE_HEADERS);
    raw.setHeader("Vary", "Origin");
  }
}

/**
 * Stateless Streamable HTTP at exactly /mcp.
 * Every request is authenticated with the same hashed bearer-token model as
 * REST (eval tokens included) before any MCP processing. Identity is captured
 * in a per-request server instance — nothing is cached across users, there is
 * no session state to leak, and commerce services are the shared authority.
 */
export function registerMcpRoute(app: FastifyInstance, db: Db, allowedOrigins: string[]): void {
  app.all(
    "/mcp",
    { config: { rateLimit: { max: 1200, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const origin = req.headers.origin;

      if (req.method === "OPTIONS") {
        reply.hijack();
        applyCorsHeaders(reply.raw, origin, allowedOrigins);
        reply.raw.writeHead(204);
        reply.raw.end();
        return;
      }

      const userId = await authenticateBearer(db, req.headers.authorization);
      if (!userId) {
        return reply.code(401).send({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32001, message: "Unauthorized: a valid bearer token is required" },
        });
      }
      req.userId = userId;

      const host = req.headers.host;
      const server = createMcpServer(db, userId);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined, // stateless mode
        enableJsonResponse: true,
        enableDnsRebindingProtection: true,
        allowedHosts: host ? [host] : undefined,
        allowedOrigins,
      });
      await server.connect(transport);
      reply.hijack();
      applyCorsHeaders(reply.raw, origin, allowedOrigins);
      try {
        await transport.handleRequest(req.raw, reply.raw, req.body);
      } catch (error) {
        app.log.error(error);
        if (!reply.raw.headersSent) {
          reply.raw.writeHead(500, { "Content-Type": "application/json" });
          reply.raw.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32603, message: "Internal server error" } }));
        }
      } finally {
        await transport.close().catch(() => undefined);
        await server.close().catch(() => undefined);
      }
    },
  );
}
