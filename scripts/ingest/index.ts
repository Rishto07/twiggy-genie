import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { createDb, ingestDataset } from "@tg/database";

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required (see .env.example)");
  const dataDir = process.env.DATA_DIR ?? "data/raw/extracted/twiggy_genie_v1";

  function readJson(file: string): unknown {
    const p = path.resolve(dataDir, file);
    if (!fs.existsSync(p)) {
      throw new Error(`Dataset file not found: ${p}\nDownload the official dataset (see README) and set DATA_DIR.`);
    }
    return JSON.parse(fs.readFileSync(p, "utf8")) as unknown;
  }

  const restaurants = readJson("restaurants.json");
  const dishes = readJson("dishes.json");
  if (!Array.isArray(restaurants) || !Array.isArray(dishes)) throw new Error("Dataset JSON must be arrays");

  const { db, pool } = createDb(url);
  try {
    const report = await ingestDataset(db, { restaurants, dishes });
    const reportPath = path.resolve("data/ingestion-report.json");
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    console.log(`Report written to ${reportPath}`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
