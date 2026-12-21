import "dotenv/config";
import { loadEnv } from "@tg/config";
import { createDb } from "@tg/database";
import { buildApp } from "./app.js";
import { advanceAllDue } from "./commerce/orders.js";

const env = loadEnv();
const { db, pool } = createDb(process.env.DATABASE_URL ?? "");
const app = await buildApp(db);
try {
  await app.listen({ host: env.HOST, port: env.PORT });
  // Simulator ticker: a convenience only — progression is derived from persisted
  // placed_at + status events, so restarts/duplicates are harmless.
  const ticker = setInterval(() => {
    void advanceAllDue(db).catch((e) => app.log.warn({ err: e }, "simulator advance failed"));
  }, 5000);
  ticker.unref?.();
} catch (error) {
  app.log.error(error);
  await pool.end();
  process.exit(1);
}
