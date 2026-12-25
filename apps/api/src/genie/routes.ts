import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { conversations, type Db } from "@tg/database";
import { assertCookieCsrf, resolveIdentity } from "../auth-context.js";
import { CommerceError } from "../commerce/errors.js";
import { cartView } from "../commerce/cart.js";
import { executePlacement, getConversationDetail, listUserConversations, runAgentTurn, type GenieEvent } from "./agent.js";
import type { LlmProvider } from "./provider.js";

const createConversationSchema = z.object({ title: z.string().trim().max(120).optional() }).strict();
const sendMessageSchema = z.object({ content: z.string().trim().min(1).max(4000) }).strict();
const confirmSchema = z.object({}).strict().default({});
const idParam = z.object({ id: z.string().uuid() });

export interface GenieRouteOptions {
  provider?: LlmProvider | null;
  mcpBaseUrl?: string;
}

function allowedOriginsFromEnv(): string[] {
  return (process.env.CORS_ORIGINS ?? "http://127.0.0.1:3000,http://localhost:3000").split(",").map((s) => s.trim()).filter(Boolean);
}

function startSse(req: FastifyRequest, reply: FastifyReply): (event: GenieEvent) => void {
  reply.hijack();
  const headers: Record<string, string> = {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-store",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  };
  const origin = req.headers.origin;
  if (origin && allowedOriginsFromEnv().includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Credentials"] = "true";
    headers["Vary"] = "Origin";
  }
  reply.raw.writeHead(200, headers);
  return (event) => {
    if (!reply.raw.writableEnded) reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
  };
}

export function registerGenieRoutes(app: FastifyInstance, db: Db, opts: GenieRouteOptions = {}): void {
  async function requireAuth(req: FastifyRequest): Promise<{ userId: string; rawToken: string }> {
    const identity = await resolveIdentity(db, req);
    if (!identity) throw new CommerceError("UNAUTHORIZED", 401, "Authentication required");
    assertCookieCsrf(req, identity.via);
    req.userId = identity.userId;
    return { userId: identity.userId, rawToken: identity.rawToken ?? "" };
  }

  function mcpBaseUrl(req: FastifyRequest): string {
    if (opts.mcpBaseUrl) return opts.mcpBaseUrl;
    if (process.env.MCP_BASE_URL) return process.env.MCP_BASE_URL;
    const protoHeader = req.headers["x-forwarded-proto"];
    const proto = (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader)?.split(",")[0]?.trim() || "http";
    const host = req.headers.host ?? "127.0.0.1:4000";
    return `${proto}://${host}`;
  }

  app.post("/api/conversations", async (req, reply) => {
    const { userId } = await requireAuth(req);
    const body = createConversationSchema.parse(req.body ?? {});
    const [row] = await db
      .insert(conversations)
      .values({ userId, channel: "web", title: body.title ?? "New conversation" })
      .returning();
    if (!row) throw new CommerceError("INTERNAL_ERROR", 500, "Could not create conversation");
    return reply.status(201).send({ conversation: { id: row.id, title: row.title, checkoutState: row.checkoutState, createdAt: row.createdAt } });
  });

  app.get("/api/conversations", async (req) => {
    const { userId } = await requireAuth(req);
    return { conversations: await listUserConversations(db, userId) };
  });

  app.get("/api/conversations/:id", async (req) => {
    const { userId } = await requireAuth(req);
    const { id } = idParam.parse(req.params);
    const detail = await getConversationDetail(db, userId, id);
    const cart = await cartView(db, userId);
    return { ...detail, cart };
  });

  app.post("/api/conversations/:id/messages", async (req, reply) => {
    const { userId, rawToken } = await requireAuth(req);
    const { id } = idParam.parse(req.params);
    const body = sendMessageSchema.parse(req.body);
    const emit = startSse(req, reply);
    const controller = new AbortController();
    req.raw.on("close", () => controller.abort());
    try {
      await runAgentTurn({
        db,
        userId,
        conversationId: id,
        userText: body.content,
        rawToken,
        mcpBaseUrl: mcpBaseUrl(req),
        provider: opts.provider,
        signal: controller.signal,
        emit,
      });
    } catch (error) {
      const code = (error as Error & { code?: string }).code ?? "INTERNAL_ERROR";
      const status = (error as Error & { statusCode?: number }).statusCode ?? 500;
      if (status === 404) {
        // Conversation not found: SSE already started, surface as error event.
        emit({ type: "error", code, message: "Conversation not found" });
      } else {
        app.log.error(error);
        emit({ type: "error", code: "INTERNAL_ERROR", message: "Something went wrong handling your message." });
      }
      emit({ type: "message_completed", conversationId: id });
    } finally {
      reply.raw.end();
    }
  });

  app.post("/api/conversations/:id/confirm", async (req, reply) => {
    const { userId, rawToken } = await requireAuth(req);
    const { id } = idParam.parse(req.params);
    confirmSchema.parse(req.body ?? {});
    const emit = startSse(req, reply);
    const controller = new AbortController();
    req.raw.on("close", () => controller.abort());
    try {
      await emit({ type: "message_started", conversationId: id });
      const text = await executePlacement({
        db,
        userId,
        conversationId: id,
        rawToken,
        mcpBaseUrl: mcpBaseUrl(req),
        signal: controller.signal,
        emit,
      });
      await emit({ type: "assistant_text_delta", text });
      await emit({ type: "message_completed", conversationId: id });
    } catch (error) {
      const status = (error as Error & { statusCode?: number }).statusCode ?? 500;
      if (status === 404) emit({ type: "error", code: "CONVERSATION_NOT_FOUND", message: "Conversation not found" });
      else {
        app.log.error(error);
        emit({ type: "error", code: "INTERNAL_ERROR", message: "Confirmation failed unexpectedly" });
      }
      await emit({ type: "message_completed", conversationId: id });
    } finally {
      reply.raw.end();
    }
  });
}
