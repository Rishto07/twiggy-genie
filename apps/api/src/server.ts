import "dotenv/config";
import { loadEnv } from "@tg/config";
import { createDb } from "@tg/database";
import { buildApp } from "./app.js";

const env = loadEnv();
const { db, pool } = createDb(process.env.DATABASE_URL ?? "");
const app = await buildApp(db);
try {
  await app.listen({ host: env.HOST, port: env.PORT });
} catch (error) {
  app.log.error(error);
  await pool.end();
  process.exit(1);
}
