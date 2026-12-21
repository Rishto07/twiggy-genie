import { createHash, randomBytes } from "node:crypto";
import argon2 from "argon2";
import { and, eq, gt, isNull } from "drizzle-orm";
import { authTokens, type Db } from "@tg/database";

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
}
export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}
export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function issueToken(
  db: Db,
  userId: string,
  scope: "session" | "eval",
  ttlMs: number,
): Promise<string> {
  const token = generateToken();
  await db.insert(authTokens).values({
    userId,
    tokenHash: hashToken(token),
    scope,
    expiresAt: new Date(Date.now() + ttlMs),
  });
  return token;
}

/** Resolves a bearer token to a user id. Identity comes only from this verified lookup. */
export async function authenticateBearer(db: Db, authorization: string | undefined): Promise<string | null> {
  if (!authorization) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
  if (!match?.[1]) return null;
  const token = match[1].trim();
  if (token.length < 20 || token.length > 200) return null;
  const rows = await db
    .select({ userId: authTokens.userId })
    .from(authTokens)
    .where(and(eq(authTokens.tokenHash, hashToken(token)), isNull(authTokens.revokedAt), gt(authTokens.expiresAt, new Date())))
    .limit(1);
  return rows[0]?.userId ?? null;
}
