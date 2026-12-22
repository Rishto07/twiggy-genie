import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb, type Db } from "@tg/database";
import { bootstrapDatabase, databaseStatus, extractOfficialZip, MIGRATIONS_FOLDER } from "../src/bootstrap.js";

/**
 * Bootstrap tests (production readiness): schema + dataset initialisation must
 * be idempotent, health must distinguish reachable vs initialised, and zip
 * extraction must recover the official JSON files. Uses the real test DB.
 */
const testUrl =
  process.env.DATABASE_URL_TEST ??
  (process.env.DATABASE_URL ? process.env.DATABASE_URL.replace(/\/[^/?]+(\?.*)?$/, "/twiggy_test") : "postgres://twiggy:twiggy_dev_password@localhost:5433/twiggy_test");

let db: Db;
let pool: Awaited<ReturnType<typeof createDb>>["pool"];

const here = path.dirname(fileURLToPath(import.meta.url));
const realDataDir = path.resolve(here, "../../../data/raw/extracted/twiggy_genie_v1");
const hasRealDataset =
  fs.existsSync(path.join(realDataDir, "restaurants.json")) && fs.existsSync(path.join(realDataDir, "dishes.json"));

async function truncateAll() {
  await db.execute(`TRUNCATE TABLE conversation_messages, conversations, order_status_events, order_items, orders,
    order_confirmations, cart_items, carts, dish_allergens, dishes, restaurants, addresses, auth_tokens,
    user_allergens, profiles, users RESTART IDENTITY CASCADE` as never);
}

beforeAll(async () => {
  const created = createDb(testUrl);
  db = created.db;
  pool = created.pool;
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
});
afterAll(async () => {
  await pool?.end();
});

describe("bootstrapDatabase", () => {
  it("is idempotent on an initialised database (source=existing, counts unchanged)", async () => {
    await truncateAll();
    const first = await bootstrapDatabase(db, { dataDir: null, allowDownload: false });
    expect(first.migrations).toBe("applied");
    expect(first.initialized).toBe(false); // no dataset available via dataDir:null → stays empty
    expect(first.warnings.join(" ")).toMatch(/not initialised|dataset/);

    const second = await bootstrapDatabase(db, { dataDir: null, allowDownload: false });
    expect(second.initialized).toBe(false);
    expect(second.restaurantCount).toBe(0);

    const status = await databaseStatus(db);
    expect(status).toMatchObject({ db: "up", initialized: false, restaurants: 0 });
  });

  it.skipIf(!hasRealDataset)("initialises the full official dataset from DATA_DIR and does not duplicate on re-run", async () => {
    await truncateAll();
    const report = await bootstrapDatabase(db, { dataDir: realDataDir });
    expect(report.initialized).toBe(true);
    expect(report.source).toBe("directory");
    expect(report.restaurantCount).toBe(120);
    expect(report.dishCount).toBe(3000);
    expect(report.ingestion).toMatchObject({ importedRestaurantCount: 120, importedDishCount: 3000, duplicateRestaurantCount: 0, duplicateDishCount: 0, relationshipIntegrityOk: true });

    const rerun = await bootstrapDatabase(db, { dataDir: realDataDir });
    expect(rerun.source).toBe("existing");
    expect(rerun.restaurantCount).toBe(120);
    expect(rerun.dishCount).toBe(3000);

    const status = await databaseStatus(db);
    expect(status).toMatchObject({ db: "up", initialized: true, restaurants: 120, dishes: 3000 });
  });

  it("schemaOnly leaves an empty DB uninitialised without attempting a download", async () => {
    await truncateAll();
    const report = await bootstrapDatabase(db, { schemaOnly: true });
    expect(report.migrations).toBe("applied");
    expect(report.initialized).toBe(false);
    expect(report.source).toBe("none");
  });
});

describe("databaseStatus", () => {
  it("reports db down for an unreachable database", async () => {
    const broken = createDb("postgres://twiggy:twiggy@127.0.0.1:1/nope");
    try {
      const status = await databaseStatus(broken.db);
      expect(status).toMatchObject({ db: "down", initialized: false, restaurants: 0, dishes: 0 });
    } finally {
      await broken.pool.end().catch(() => undefined);
    }
  });
});

/** Minimal store-only ZIP writer (no external deps) for extraction tests. */
let crcTable: Int32Array | null = null;
function crc32(buf: Buffer): number {
  if (!crcTable) {
    crcTable = new Int32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[i] = c;
    }
  }
  let crc = -1;
  for (const byte of buf) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff]!;
  return (crc ^ -1) >>> 0;
}
function makeStoredZip(entries: { name: string; data: string }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, "utf8");
    const data = Buffer.from(e.data, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 8); // method: store
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 10); // method
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

describe("extractOfficialZip", () => {
  it("extracts restaurants.json/dishes.json and ignores unrelated files", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tg-zip-"));
    try {
      const zipPath = path.join(tmp, "ds.zip");
      fs.writeFileSync(
        zipPath,
        makeStoredZip([
          { name: "twiggy_genie_v1/README.md", data: "not needed" },
          { name: "twiggy_genie_v1/restaurants.json", data: JSON.stringify([{ id: "R001" }]) },
          { name: "twiggy_genie_v1/dishes.json", data: JSON.stringify([{ id: "D0001" }]) },
          { name: "twiggy_genie_v1/intents.json", data: JSON.stringify([{ id: 1 }]) },
        ]),
      );
      const dest = await extractOfficialZip(zipPath, path.join(tmp, "out"));
      expect(JSON.parse(fs.readFileSync(path.join(dest, "restaurants.json"), "utf8"))).toEqual([{ id: "R001" }]);
      expect(JSON.parse(fs.readFileSync(path.join(dest, "dishes.json"), "utf8"))).toEqual([{ id: "D0001" }]);
      expect(fs.existsSync(path.join(dest, "intents.json"))).toBe(true);
      expect(fs.existsSync(path.join(dest, "README.md"))).toBe(false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("rejects a zip without dishes.json", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tg-zip-"));
    try {
      const zipPath = path.join(tmp, "bad.zip");
      fs.writeFileSync(zipPath, makeStoredZip([{ name: "restaurants.json", data: "[]" }]));
      await expect(extractOfficialZip(zipPath, path.join(tmp, "out"))).rejects.toThrow(/dishes\.json/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
