import "dotenv/config";
import { loadEnv } from "@tg/config";
import { createDb } from "@tg/database";
import { buildApp } from "./app.js";
import { bootstrapDatabase, sanitizeErrorMessage } from "./bootstrap.js";
import { advanceAllDue } from "./commerce/orders.js";

const env = loadEnv();
const { db, pool } = createDb(process.env.DATABASE_URL ?? "");

try {
  // Never listen or report readiness before migrations & official dataset are verified.
  await bootstrapDatabase(db, pool);

  const app = await buildApp(db);
  await app.listen({ host: env.HOST, port: env.PORT });
  // Simulator ticker: a convenience only — progression is derived from persisted
  // placed_at + status events, so restarts/duplicates are harmless.
  const ticker = setInterval(() => {
    void advanceAllDue(db).catch((e) => app.log.warn({ err: e }, "simulator advance failed"));
  }, 5000);
  ticker.unref?.();
} catch (error) {
  console.error(`[server] Startup aborted: ${sanitizeErrorMessage(error)}`);
  await pool.end().catch(() => undefined);
  process.exit(1);
}
