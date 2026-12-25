import type { FastifyReply, FastifyRequest } from "fastify";
import type { Db } from "@tg/database";
import { authenticateBearer } from "./auth.js";

export const SESSION_COOKIE = "tg_session";
const SESSION_MAX_AGE_S = 7 * 24 * 60 * 60;

export function parseCookieHeader(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export interface ResolvedIdentity {
  userId: string;
  via: "header" | "cookie";
  rawToken?: string;
}

/**
 * Browser sessions use the httpOnly cookie; API/MCP clients keep using the
 * Authorization header (unchanged). Header wins when both are present.
 */
export async function resolveIdentity(db: Db, req: FastifyRequest): Promise<ResolvedIdentity | null> {
  const authHeader = req.headers.authorization;
  if (authHeader) {
    const userId = await authenticateBearer(db, authHeader);
    if (userId) {
      const raw = /^Bearer\s+(.+)$/i.exec(authHeader.trim())?.[1]?.trim();
      return { userId, via: "header", rawToken: raw };
    }
    return null;
  }
  const cookieToken = parseCookieHeader(req.headers.cookie, SESSION_COOKIE);
  if (cookieToken) {
    const userId = await authenticateBearer(db, `Bearer ${cookieToken}`);
    if (userId) return { userId, via: "cookie", rawToken: cookieToken };
  }
  return null;
}

/** Cookie-authenticated mutations must carry the custom request header (CSRF defence-in-depth with SameSite + Origin allow-list). */
export function assertCookieCsrf(req: FastifyRequest, via: "header" | "cookie"): void {
  if (via !== "cookie") return;
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  if (req.headers["x-tg-request"] !== "1") {
    const err = new Error("Missing X-TG-Request header for cookie-authenticated request") as Error & { statusCode?: number; code?: string };
    err.statusCode = 403;
    err.code = "CSRF_REJECTED";
    throw err;
  }
}

function buildCookie(value: string, maxAge: number): string {
  const secure = process.env.COOKIE_SECURE === "true" || process.env.NODE_ENV === "production";
  // Cross-site frontends (e.g. twiggy-web.onrender.com → twiggy-api.onrender.com)
  // require SameSite=None; Secure so fetch/EventSource send the session cookie.
  const sameSite = process.env.COOKIE_SAMESITE ?? (secure ? "None" : "Lax");
  const parts = [`${SESSION_COOKIE}=${value}`, "HttpOnly", "Path=/", `SameSite=${sameSite}`, `Max-Age=${maxAge}`];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.header("set-cookie", buildCookie(encodeURIComponent(token), SESSION_MAX_AGE_S));
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.header("set-cookie", buildCookie("", 0));
}
