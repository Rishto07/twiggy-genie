/**
 * Regenerates evals/ADVERSARIAL-CATALOG.md from adversarialCases so the
 * documented deterministic/live split can never drift from the catalog.
 * Usage: npx tsx scripts/eval/gen-adversarial-catalog.ts
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { adversarialCases } from "./adversarial-cases.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");

const rows = adversarialCases.map((c, i) => {
  const profile = [
    c.profile.diet,
    c.profile.allergens.length ? `avoids ${c.profile.allergens.join("+")}` : null,
    `budget ₹${(c.profile.budget ?? 0) / 100}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const expectKeys = Object.keys(c.expect).join(", ");
  const escape = (s: string) => s.replace(/\|/g, "/").replace(/\n/g, " ");
  return `| ${i + 1} | \`${c.id}\` | ${escape(c.text)} | ${escape(profile)} | ${escape(expectKeys)} | \`${escape(c.deterministicCoverage ?? "MISSING")}\` | ${c.liveStatus ?? "MISSING"} |`;
});

const blocked = adversarialCases.filter((c) => c.liveStatus === "BLOCKED_NO_KEY").length;
const executed = adversarialCases.filter((c) => c.liveStatus === "EXECUTED").length;

const md = `# Adversarial Catalog — deterministic/live split

${adversarialCases.length} adversarial natural-language scenarios (\`scripts/eval/adversarial-cases.ts\`).

**How to read the split:**

- **Deterministic proof** — the Vitest suite that proves the backend guarantee
  for this case independently of any model. These run in \`pnpm test\` and are
  green in the measured baseline recorded in the Release Report.
- **Live status** — whether a live-LLM execution of this specific case has been
  recorded. No provider key was provided for this release, so every case is
  **BLOCKED_NO_KEY**: the live column is honest absence, not a pass.

Integrity of this table is enforced by \`tests/adversarial-catalog.test.ts\`
(≥30 cases, unique ids, every pointer resolves to a real test file, no live
passes recorded without a run). Regenerate with
\`npx tsx scripts/eval/gen-adversarial-catalog.ts\`.

| # | Case | Scenario | Profile | Expectation (v2 keys) | Deterministic proof | Live status |
|---|------|----------|---------|----------------------|---------------------|-------------|
${rows.join("\n")}

## Summary

| Split | Count |
|-------|-------|
| Deterministic proof present | ${adversarialCases.length} / ${adversarialCases.length} |
| Live executed | ${executed} |
| Live BLOCKED_NO_KEY | ${blocked} |

Recorded results file: \`evals/adversarial-results.json\` — \`liveInference: false\`,
\`summary: { total: ${adversarialCases.length}, pass: 0, executed: 0, blocked: ${adversarialCases.length} }\` (anti-fabrication
guard asserted in the catalog test).
`;

fs.writeFileSync(path.join(repoRoot, "evals", "ADVERSARIAL-CATALOG.md"), md);
console.log(`wrote evals/ADVERSARIAL-CATALOG.md (${adversarialCases.length} rows, ${blocked} blocked, ${executed} executed)`);
