import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  EXPECTED_DISHES,
  EXPECTED_RESTAURANTS,
  findFileRecursive,
  resolveMigrationsFolder,
  sanitizeErrorMessage,
} from "../src/bootstrap.js";

describe("production database bootstrap helpers", () => {
  it("redacts database URLs and secrets from error messages", () => {
    const msg = sanitizeErrorMessage(
      new Error("connect failed for postgresql://twiggy:supersecret@dpg-123.render.com/twiggy?password=abc token=xyz"),
    );
    expect(msg).not.toContain("supersecret");
    expect(msg).not.toContain("dpg-123.render.com");
    expect(msg).not.toContain("abc");
    expect(msg).not.toContain("xyz");
    expect(msg).toContain("postgres://[REDACTED]");
  });

  it("locates the bundled Drizzle migrations folder with _journal.json", () => {
    const folder = resolveMigrationsFolder();
    expect(fs.existsSync(path.join(folder, "meta/_journal.json"))).toBe(true);
    expect(fs.existsSync(path.join(folder, "0000_faithful_ghost_rider.sql"))).toBe(true);
    expect(fs.existsSync(path.join(folder, "0003_flawless_wrecking_crew.sql"))).toBe(true);
  });

  it("returns null safely when dataset directory does not exist", () => {
    expect(findFileRecursive(path.resolve("nonexistent-dir-xyz"), "restaurants.json")).toBeNull();
  });

  it("expects the official competition dataset counts", () => {
    expect(EXPECTED_RESTAURANTS).toBe(120);
    expect(EXPECTED_DISHES).toBe(3000);
  });
});
