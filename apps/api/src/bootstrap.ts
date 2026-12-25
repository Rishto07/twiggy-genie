import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { ingestDataset, type Db } from "@tg/database";

interface PgClient {
  query(text: string): Promise<unknown>;
  release(): void;
}
interface PgPool {
  connect(): Promise<PgClient>;
}

const execFileAsync = promisify(execFile);

/** Stable arbitrary 64-bit key for PostgreSQL session advisory locking. */
const BOOTSTRAP_LOCK_ID = "7483920172";
export const OFFICIAL_DATASET_URL =
  "https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip";
export const EXPECTED_RESTAURANTS = 120;
export const EXPECTED_DISHES = 3000;

export interface BootstrapLogger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

const defaultLogger: BootstrapLogger = {
  info: (msg) => console.log(`[bootstrap] ${msg}`),
  warn: (msg) => console.warn(`[bootstrap] ${msg}`),
  error: (msg) => console.error(`[bootstrap] ${msg}`),
};

/** Remove potential secrets / connection strings from error messages before logging. */
export function sanitizeErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return raw
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, "postgres://[REDACTED]")
    .replace(/(password|secret|token|key)=([^\s&'"]+)/gi, "$1=[REDACTED]")
    .slice(0, 400);
}

/** Locate the bundled Drizzle migrations folder relative to this compiled file or cwd. */
export function resolveMigrationsFolder(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, "../../../packages/database/migrations"),
    path.resolve(process.cwd(), "packages/database/migrations"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "meta/_journal.json"))) return dir;
  }
  throw new Error(`Drizzle migrations folder not found (checked: ${candidates.join(", ")})`);
}

/** Recursively locate a file by basename within a root directory (max depth 3). */
export function findFileRecursive(root: string, filename: string, depth = 0): string | null {
  if (depth > 3 || !fs.existsSync(root)) return null;
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name);
    if (entry.isFile() && entry.name === filename) return full;
    if (entry.isDirectory()) {
      const found = findFileRecursive(full, filename, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

async function readLocalDataset(dataDir: string): Promise<{ restaurants: unknown[]; dishes: unknown[] } | null> {
  const restPath = findFileRecursive(dataDir, "restaurants.json");
  const dishPath = findFileRecursive(dataDir, "dishes.json");
  if (!restPath || !dishPath) return null;
  const restaurants = JSON.parse(fs.readFileSync(restPath, "utf8")) as unknown;
  const dishes = JSON.parse(fs.readFileSync(dishPath, "utf8")) as unknown;
  if (!Array.isArray(restaurants) || !Array.isArray(dishes)) {
    throw new Error("Dataset JSON files must contain top-level arrays");
  }
  return { restaurants, dishes };
}

async function downloadAndExtractDataset(url: string, logger: BootstrapLogger): Promise<{ restaurants: unknown[]; dishes: unknown[] }> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "twiggy-dataset-"));
  const zipPath = path.join(tmpDir, "dataset.zip");
  const extractDir = path.join(tmpDir, "extracted");
  fs.mkdirSync(extractDir, { recursive: true });
  try {
    logger.info("Downloading official dataset archive...");
    const res = await fetch(url, { signal: AbortSignal.timeout(45_000) });
    if (!res.ok) throw new Error(`Dataset download failed with HTTP ${res.status}`);
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.byteLength < 1024) throw new Error("Downloaded dataset archive is unexpectedly small");
    fs.writeFileSync(zipPath, buffer);
    logger.info(`Downloaded archive (${buffer.byteLength} bytes); extracting...`);

    if (process.platform === "win32") {
      await execFileAsync("powershell.exe", [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`,
      ]);
    } else {
      await execFileAsync("unzip", ["-oq", zipPath, "-d", extractDir]);
    }

    const data = await readLocalDataset(extractDir);
    if (!data) throw new Error("Extracted dataset archive is missing restaurants.json or dishes.json");
    return data;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function getCatalogueCounts(db: Db): Promise<{ restaurants: number; dishes: number }> {
  const rRows = await db.execute(sql`select count(*)::int as c from restaurants`);
  const dRows = await db.execute(sql`select count(*)::int as c from dishes`);
  const rCount = Number((rRows.rows[0] as { c?: unknown } | undefined)?.c ?? 0);
  const dCount = Number((dRows.rows[0] as { c?: unknown } | undefined)?.c ?? 0);
  return { restaurants: rCount, dishes: dCount };
}

export interface BootstrapOptions {
  logger?: BootstrapLogger;
  maxAttempts?: number;
  dataDir?: string;
  datasetUrl?: string;
  skipIfInitialized?: boolean;
}

/**
 * Idempotent, concurrency-safe production database bootstrap:
 *  1. Acquires a PostgreSQL advisory lock so concurrent replicas serialize safely.
 *  2. Applies pending Drizzle migrations (preserving all existing user data).
 *  3. If the catalogue is uninitialized (< 120 restaurants or < 3000 dishes),
 *     loads the official dataset from DATA_DIR or downloads it from DATASET_URL
 *     and upserts it idempotently.
 *  4. Verifies exact catalogue counts on a fresh database before returning.
 */
export async function bootstrapDatabase(
  db: Db,
  pool: PgPool,
  opts: BootstrapOptions = {},
): Promise<{ restaurants: number; dishes: number; migrated: boolean; ingested: boolean }> {
  const logger = opts.logger ?? defaultLogger;
  const maxAttempts = opts.maxAttempts ?? 5;
  const dataDir = opts.dataDir ?? process.env.DATA_DIR ?? "data/raw/extracted/twiggy_genie_v1";
  const datasetUrl = opts.datasetUrl ?? process.env.DATASET_URL ?? OFFICIAL_DATASET_URL;
  const migrationsFolder = resolveMigrationsFolder();

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let lockClient: PgClient | null = null;
    try {
      lockClient = await pool.connect();
      logger.info(`Bootstrap attempt ${attempt}/${maxAttempts}: acquiring advisory lock...`);
      await lockClient.query(`select pg_advisory_lock(${BOOTSTRAP_LOCK_ID})`);

      logger.info("Applying Drizzle migrations...");
      await migrate(db, { migrationsFolder });
      logger.info("Migrations verified.");

      const before = await getCatalogueCounts(db);
      if (before.restaurants >= EXPECTED_RESTAURANTS && before.dishes >= EXPECTED_DISHES) {
        logger.info(`Catalogue already initialized (${before.restaurants} restaurants, ${before.dishes} dishes). Skipping ingestion.`);
        return { restaurants: before.restaurants, dishes: before.dishes, migrated: true, ingested: false };
      }

      logger.info(`Catalogue incomplete (${before.restaurants} restaurants, ${before.dishes} dishes); loading official dataset...`);
      const localData = await readLocalDataset(dataDir);
      const dataset = localData ?? (await downloadAndExtractDataset(datasetUrl, logger));

      const report = await ingestDataset(db, dataset);
      if (!report.relationshipIntegrityOk) {
        throw new Error(`Dataset relationship integrity check failed (orphanDishes=${report.orphanDishCount})`);
      }

      const after = await getCatalogueCounts(db);
      logger.info(`Ingestion complete: ${after.restaurants} restaurants, ${after.dishes} dishes (invalid=${report.invalidRestaurantCount + report.invalidDishCount}).`);

      if (before.restaurants === 0 && before.dishes === 0) {
        if (after.restaurants !== EXPECTED_RESTAURANTS || after.dishes !== EXPECTED_DISHES) {
          throw new Error(
            `Unexpected catalogue counts after fresh bootstrap: got ${after.restaurants} restaurants and ${after.dishes} dishes (expected ${EXPECTED_RESTAURANTS}/${EXPECTED_DISHES})`,
          );
        }
      }

      return { restaurants: after.restaurants, dishes: after.dishes, migrated: true, ingested: true };
    } catch (error) {
      lastError = error;
      logger.warn(`Bootstrap attempt ${attempt}/${maxAttempts} failed: ${sanitizeErrorMessage(error)}`);
      if (attempt < maxAttempts) {
        const delayMs = Math.min(1500 * 2 ** (attempt - 1), 20_000);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    } finally {
      if (lockClient) {
        await lockClient.query(`select pg_advisory_unlock(${BOOTSTRAP_LOCK_ID})`).catch(() => undefined);
        lockClient.release();
      }
    }
  }

  const finalMessage = `Database bootstrap failed after ${maxAttempts} attempts: ${sanitizeErrorMessage(lastError)}`;
  logger.error(finalMessage);
  throw new Error(finalMessage);
}
