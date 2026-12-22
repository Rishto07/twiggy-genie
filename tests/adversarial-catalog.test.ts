import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { adversarialCases } from "../scripts/eval/adversarial-cases.js";

/**
 * ADVERSARIAL CATALOG integrity (deterministic split, no live claims).
 *
 * The catalog must be ≥30 clearly split scenarios:
 *  - deterministic side: every case names a real Vitest suite that proves the
 *    backend guarantee independently of any model;
 *  - live side: every case carries an explicit liveStatus, and the recorded
 *    results file must agree with it (0 live passes while no key was provided).
 *
 * This suite validates the CATALOG and its recorded results — it does not run
 * a model and makes no behavioural claims of its own.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const resultsPath = path.join(repoRoot, "evals", "adversarial-results.json");

describe("adversarial catalog (≥30 cases, deterministic/live split)", () => {
  it("has at least 30 uniquely-identified adversarial cases", () => {
    expect(adversarialCases.length).toBeGreaterThanOrEqual(30);
    const ids = adversarialCases.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of adversarialCases) {
      expect(c.suite).toBe("adversarial");
      expect(c.text.length).toBeGreaterThanOrEqual(8); // shortest real prompt e.g. "Find lunch"
      expect(Object.keys(c.expect).length).toBeGreaterThan(0);
    }
  });

  it("every case names a deterministic proof that exists in the repo", () => {
    const testDirs = [path.join(repoRoot, "apps", "api", "tests"), path.join(repoRoot, "tests")];
    for (const c of adversarialCases) {
      const pointer = c.deterministicCoverage;
      expect(pointer, `${c.id} missing deterministicCoverage`).toBeTruthy();
      const fileMatch = /^([\w.-]+\.test\.ts)\s*:\s*(.+)$/.exec(pointer!);
      expect(fileMatch, `${c.id} pointer not in 'file.test.ts: description' form: ${pointer}`).toBeTruthy();
      const [, fileName, description] = fileMatch!;
      expect(description.trim().length, `${c.id} empty pointer description`).toBeGreaterThan(5);
      const exists = testDirs.some((dir) => fs.existsSync(path.join(dir, fileName)));
      expect(exists, `${c.id} points at missing test file ${fileName}`).toBe(true);
    }
  });

  it("every case carries an explicit live status (the split is recorded, not implied)", () => {
    for (const c of adversarialCases) {
      expect(["BLOCKED_NO_KEY", "EXECUTED"], `${c.id} bad liveStatus`).toContain(c.liveStatus);
      // This session has no provider key: nothing may be marked EXECUTED here.
      expect(c.liveStatus, `${c.id} claims live execution without a key`).toBe("BLOCKED_NO_KEY");
    }
  });

  it("recorded results agree with the split: no live passes claimed without a run", () => {
    const results = JSON.parse(fs.readFileSync(resultsPath, "utf8")) as {
      liveInference: boolean;
      summary: { total: number; pass: number; executed: number; blocked: number };
    };
    expect(results.summary.total).toBe(adversarialCases.length);
    if (!results.liveInference) {
      // Anti-fabrication guard: without live inference there are zero passes.
      expect(results.summary.pass).toBe(0);
      expect(results.summary.executed).toBe(0);
      expect(results.summary.blocked).toBe(adversarialCases.length);
    }
  });
});
