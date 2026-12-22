import "dotenv/config";
import { loadEnv } from "@tg/config";
import { createDb } from "@tg/database";
import { buildApp } from "./app.js";
import { bootstrapDatabase } from "./bootstrap.js";
import { advanceAllDue } from "./commerce/orders.js";

const env = loadEnv();
const { db, pool } = createDb(process.env.DATABASE_URL ?? "");
const app = await buildApp(db);
try {
  // Idempotent schema + dataset initialisation before accepting traffic
  // (fixes 42P01 "relation does not exist" on an uninitialised production DB).
  if (process.env.BOOTSTRAP_DB !== "off") {
    const report = await bootstrapDatabase(db, { log: (msg, meta) => app.log.info(meta ?? {}, msg) });
    if (report.warnings.length > 0) {
      for (const warning of report.warnings) app.log.warn({ bootstrap: report }, warning);
    }
    app.log.info({ bootstrap: report }, "database bootstrap complete");
    if (!report.initialized) {
      app.log.error(
        { bootstrap: report },
        "database is NOT initialised — /api/health will report 503 until the dataset is present",
      );
    }
  }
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
