import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM encryption for pending MCP confirmation tokens at rest.
 * Key from GENIE_ENCRYPTION_KEY (base64 32-byte or hex 64-char). In non-production
 * without a configured key an ephemeral per-process key is generated (pending
 * confirmations also expire in ~5 minutes, so restart loss is bounded) — production
 * must set a stable key or encryption is refused.
 */
let ephemeralKey: Buffer | null = null;

function getKey(): Buffer {
  const raw = process.env.GENIE_ENCRYPTION_KEY;
  if (raw) {
    const buf = /^[0-9a-fA-F]{64}$/.test(raw.trim()) ? Buffer.from(raw.trim(), "hex") : Buffer.from(raw.trim(), "base64");
    if (buf.length !== 32) throw new Error("GENIE_ENCRYPTION_KEY must decode to 32 bytes (base64 or hex)");
    return buf;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("GENIE_ENCRYPTION_KEY is required in production");
  }
  if (!ephemeralKey) {
    ephemeralKey = randomBytes(32);
    console.warn("[genie] GENIE_ENCRYPTION_KEY not set; using ephemeral dev key (pending confirmations will not survive restart)");
  }
  return ephemeralKey;
}

export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getKey(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString("base64")}.${tag.toString("base64")}.${enc.toString("base64")}`;
}

export function decryptSecret(payload: string): string | null {
  try {
    const [version, ivB64, tagB64, dataB64] = payload.split(".");
    if (version !== "v1" || !ivB64 || !tagB64 || !dataB64) return null;
    const decipher = createDecipheriv("aes-256-gcm", getKey(), Buffer.from(ivB64, "base64"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
