import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { DATA_DIR, parseArgs, runSuite, type EvalCase } from "./harness.js";
import { adversarialCases } from "./adversarial-cases.js";

/**
 * pnpm eval:genie [--suite official|adversarial] [--limit N] [--case 1,2]
 *   [--provider p] [--model m] [--concurrency N] [--resume] [--output file]
 *
 * Without LLM credentials the harness refuses to fake results: it writes a
 * BLOCKED report with every case marked unexecuted and exits 2.
 */
const args = parseArgs(process.argv.slice(2));

interface OfficialIntent {
  id: number;
  profile: { diet: string; allergens: string[]; city: string; budget?: number };
  text: string;
  expect: Record<string, unknown>;
}

function loadOfficialCases(): EvalCase[] {
  const file = path.resolve(DATA_DIR, "intents.json");
  const intents = JSON.parse(fs.readFileSync(file, "utf8")) as OfficialIntent[];
  return intents.map((i) => ({
    id: `intent-${i.id}`,
    suite: "official" as const,
    intentId: i.id,
    profile: i.profile,
    text: i.text,
    expect: i.expect,
  }));
}

function gitSha(): string {
  try {
    return execSync("git rev-parse HEAD").toString().trim();
  } catch {
    return "unknown";
  }
}

async function main(): Promise<void> {
  const cases = args.suite === "adversarial" ? adversarialCases : loadOfficialCases();
  const selected = args.cases ? cases.filter((c) => (c.intentId !== undefined ? args.cases!.includes(c.intentId) : true)) : cases;
  const limited = args.limit ? selected.slice(0, args.limit) : selected;
  const providerKey = process.env.LLM_API_KEY || process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY || process.env.OPENROUTER_API_KEY;
  // Evaluator-validation fixtures (LLM_PROVIDER=stub): deterministic, no key needed.
  // Results are fixture-validation evidence, NEVER live-model benchmark numbers.
  const isFixture = (args.provider ?? process.env.LLM_PROVIDER ?? "").toLowerCase() === "stub";
  const meta = {
    dataset: "twiggy_genie_v1 (official)",
    commitSha: gitSha(),
    provider: args.provider ?? process.env.LLM_PROVIDER ?? "gemini",
    model: args.model ?? process.env.LLM_MODEL ?? "(provider default)",
    liveInference: Boolean(providerKey) && !isFixture,
    fixture: isFixture ? (process.env.GENIE_STUB_MODE ?? "noop") : null,
  };

  if (!providerKey && !isFixture) {
    const blocked = {
      ...meta,
      status: "BLOCKED",
      reason:
        "No LLM provider API key configured (LLM_API_KEY / GEMINI_API_KEY / GROQ_API_KEY / OPENAI_API_KEY / OPENROUTER_API_KEY). Live natural-language evaluation was NOT executed; no results are claimed. Deterministic mechanism coverage lives in the Vitest suites.",
      generatedAt: new Date().toISOString(),
      suite: args.suite,
      summary: { total: limited.length, pass: 0, fail: 0, blocked: limited.length, error: 0, executed: 0, taskSuccessRateExecuted: null, taskSuccessRateTotal: null },
      results: limited.map((c) => ({
        caseId: c.id,
        suite: c.suite,
        intentId: c.intentId,
        intent: c.text,
        profile: c.profile,
        expected: c.expect,
        deterministicCoverage: c.deterministicCoverage ?? null,
        status: "BLOCKED",
        failureReason: "LLM provider not configured",
      })),
    };
    const out = path.resolve(args.output.replace(/\.jsonl$/, ".json"));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(blocked, null, 2));
    console.log(JSON.stringify({ status: "BLOCKED", suite: args.suite, cases: limited.length, executed: 0 }, null, 2));
    console.log(`Report written to ${out}`);
    process.exit(2);
  }

  const report = await runSuite(limited, args, meta);
  const out = path.resolve(args.output.replace(/\.jsonl$/, ".json"));
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ status: "EXECUTED", suite: args.suite, ...report.summary }, null, 2));
  console.log(`Report written to ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
