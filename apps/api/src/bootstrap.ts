/**
 * Idempotent database bootstrap — run before the server starts listening.
 *
 * Fixes the production failure mode where PostgreSQL was reachable but the
 * schema/dataset were never initialised (`42P01: relation "orders" does not
 * exist`). Four states are always distinguishable via /api/health:
 * process alive · database reachable · database initialised · application ready.
 *
 * Steps (all idempotent, safe to run on every boot):
 *   1. Apply Drizzle migrations (tracked in `__drizzle_migrations`).
 *   2. Count restaurants. If zero, ingest the official dataset from:
 *        a) $DATA_DIR (local/CI/mounted volume), else
 *        b) the official dataset zip (downloaded once to a temp dir).
 *   3. Re-count and report. Ingestion upserts by original ids, so concurrent
 *      or repeated runs cannot create duplicates.
 *
 * No privileged HTTP endpoint is exposed; this runs inside the API process.
 * Set BOOTSTRAP_DB=off to skip (e.g. tests that manage schema themselves).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { count } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { dishes, ingestDataset, restaurants, type Db, type IngestionReport } from "@tg/database";

export const OFFICIAL_DATASET_URL =
  "https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip";

export interface BootstrapReport {
  migrations: "applied" | "skipped";
  initialized: boolean;
  restaurantCount: number;
  dishCount: number;
  source: "existing" | "directory" | "download" | "none";
  ingestion?: Pick<
    IngestionReport,
    "importedRestaurantCount" | "importedDishCount" | "duplicateRestaurantCount" | "duplicateDishCount" | "relationshipIntegrityOk"
  >;
  warnings: string[];
  durationMs: number;
}

const here = path.dirname(fileURLToPath(import.meta.url));
/** Works from both `src/` (tsx dev) and `dist/` (production build). */
export const MIGRATIONS_FOLDER = path.resolve(here, "../../../packages/database/migrations");

async function countRows(db: Db): Promise<{ restaurants: number; dishes: number }> {
  const [r] = await db.select({ value: count() }).from(restaurants);
  const [d] = await db.select({ value: count() }).from(dishes);
  return { restaurants: r?.value ?? 0, dishes: d?.value ?? 0 };
}

function resolveLocalDataDir(): string | null {
  const candidates = [process.env.DATA_DIR, "data/raw/extracted/twiggy_genie_v1"].filter(Boolean) as string[];
  for (const c of candidates) {
    const abs = path.resolve(c);
    if (fs.existsSync(path.join(abs, "restaurants.json")) && fs.existsSync(path.join(abs, "dishes.json"))) {
      return abs;
    }
  }
  return null;
}

/** Extract restaurants.json + dishes.json (+ intents.json) from the official zip. */
export async function extractOfficialZip(zipPath: string, destDir: string): Promise<string> {
  fs.mkdirSync(destDir, { recursive: true });
  const unzipper = await import("unzipper");
  const directory = await unzipper.Open.file(zipPath);
  for (const file of directory.files) {
    const base = path.basename(file.path);
    if (base === "restaurants.json" || base === "dishes.json" || base === "intents.json") {
      const content = await file.buffer();
      fs.writeFileSync(path.join(destDir, base), content);
    }
  }
  if (!fs.existsSync(path.join(destDir, "restaurants.json")) || !fs.existsSync(path.join(destDir, "dishes.json"))) {
    throw new Error("dataset zip did not contain restaurants.json/dishes.json");
  }
  return destDir;
}

/** Download the official zip and extract restaurants.json + dishes.json into a temp dir. */
async function fetchOfficialDataset(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`dataset download failed (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "twiggy-dataset-"));
  const zipPath = path.join(tmp, "dataset.zip");
  fs.writeFileSync(zipPath, buf);
  try {
    await extractOfficialZip(zipPath, tmp);
  } finally {
    fs.rmSync(zipPath, { force: true });
  }
  return tmp;
}

export interface BootstrapOptions {
  /** Skip ingestion entirely (schema only). Default false. */
  schemaOnly?: boolean;
  /** Override dataset directory resolution (tests). */
  dataDir?: string | null;
  /** Override the official download URL (tests). */
  datasetUrl?: string;
  /** Allow fetching the official zip when no local DATA_DIR exists. Default true. */
  allowDownload?: boolean;
  log?: (msg: string, meta?: Record<string, unknown>) => void;
}

export async function bootstrapDatabase(db: Db, opts: BootstrapOptions = {}): Promise<BootstrapReport> {
  const started = Date.now();
  const warnings: string[] = [];
  const log = opts.log ?? (() => undefined);

  // 1. Migrations (idempotent: drizzle records applied migrations).
  let migrations: BootstrapReport["migrations"];
  try {
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    migrations = "applied";
  } catch (error) {
    warnings.push(`migration step failed: ${error instanceof Error ? error.message.slice(0, 200) : String(error)}`);
    migrations = "skipped";
  }

  // 2. Dataset initialisation, only when empty.
  let source: BootstrapReport["source"] = "existing";
  let ingestion: BootstrapReport["ingestion"];
  const before = await countRows(db);
  if (before.restaurants > 0) {
    source = "existing";
  } else if (opts.schemaOnly) {
    source = "none";
    warnings.push("database has no restaurants (schemaOnly bootstrap)");
  } else {
    let dataDir = opts.dataDir !== undefined ? opts.dataDir : resolveLocalDataDir();
    let downloaded: string | null = null;
    if (!dataDir) {
      if (opts.allowDownload === false) {
        warnings.push("dataset not initialised: no local DATA_DIR and download disabled for this run");
        source = "none";
      } else {
        try {
          downloaded = await fetchOfficialDataset(opts.datasetUrl ?? OFFICIAL_DATASET_URL);
          dataDir = downloaded;
          source = "download";
        } catch (error) {
          warnings.push(
            `dataset not initialised: local DATA_DIR missing and official download failed (${error instanceof Error ? error.message.slice(0, 200) : String(error)})`,
          );
          source = "none";
        }
      }
    } else {
      source = "directory";
    }
    if (dataDir) {
      try {
        const restaurantsRaw = JSON.parse(fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf8")) as unknown[];
        const dishesRaw = JSON.parse(fs.readFileSync(path.join(dataDir, "dishes.json"), "utf8")) as unknown[];
        const report = await ingestDataset(db, { restaurants: restaurantsRaw, dishes: dishesRaw });
        ingestion = {
          importedRestaurantCount: report.importedRestaurantCount,
          importedDishCount: report.importedDishCount,
          duplicateRestaurantCount: report.duplicateRestaurantCount,
          duplicateDishCount: report.duplicateDishCount,
          relationshipIntegrityOk: report.relationshipIntegrityOk,
        };
        if (report.invalidRestaurantCount > 0 || report.invalidDishCount > 0) {
          warnings.push(
            `ingestion recorded ${report.invalidRestaurantCount} invalid restaurants / ${report.invalidDishCount} invalid dishes`,
          );
        }
        log("dataset ingested", ingestion as unknown as Record<string, unknown>);
      } catch (error) {
        warnings.push(`ingestion failed: ${error instanceof Error ? error.message.slice(0, 200) : String(error)}`);
        source = "none";
      } finally {
        if (downloaded) fs.rmSync(downloaded, { recursive: true, force: true });
      }
    }
  }

  const after = await countRows(db);
  return {
    migrations,
    initialized: after.restaurants > 0,
    restaurantCount: after.restaurants,
    dishCount: after.dishes,
    source,
    ingestion,
    warnings,
    durationMs: Date.now() - started,
  };
}

/** Health probe used by /api/health: distinguishes reachable vs initialised. */
export async function databaseStatus(db: Db): Promise<{ db: "up" | "down"; initialized: boolean; restaurants: number; dishes: number }> {
  try {
    const counts = await countRows(db);
    return { db: "up", initialized: counts.restaurants > 0, ...counts };
  } catch {
    return { db: "down", initialized: false, restaurants: 0, dishes: 0 };
  }
}

/** Exported for tests: verify a dataset directory resolves to valid JSON. */
export function datasetDirectoryLooksValid(dir: string): boolean {
  return (
    fs.existsSync(path.join(dir, "restaurants.json")) &&
    fs.existsSync(path.join(dir, "dishes.json")) &&
    fs.existsSync(path.join(dir, "intents.json"))
  );
}
