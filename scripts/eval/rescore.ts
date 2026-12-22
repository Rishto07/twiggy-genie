import fs from "node:fs";
import { caseClass, v2Verdict, type CaseResult } from "./harness.js";

/**
 * Re-scores a recorded evaluation file under methodology v2.
 * This is NOT a re-run: it uses only evidence already stored in the file.
 * Cases whose v2 verdict depends on data the old format did not record
 * (assistant text for refusal cases) are marked NEEDS_RERUN rather than guessed.
 *
 * Usage: pnpm tsx scripts/eval/rescore.ts evals/baseline-results.json evals/baseline-v2-rescored.json
 */
const [, , inputPath = "evals/baseline-results.json", outputPath = "evals/baseline-v2-rescored.json"] = process.argv;
const data = JSON.parse(fs.readFileSync(inputPath, "utf8")) as { results: CaseResult[]; summary?: Record<string, unknown> };

const rescored = data.results.map((r) => {
  const hasText = typeof r.actualBehavior.assistantText === "string";
  const cls = caseClass(r.expected);
  if ((cls === "refusal" || cls === "constraint") && r.toolCalls === 0 && !hasText) {
    return { caseId: r.caseId, intentId: r.intentId, category: cls, oldStatus: r.status, newStatus: "NEEDS_RERUN", detail: "no tool activity and no recorded assistant text" };
  }
  const verdict = v2Verdict(r.expected, r.actualBehavior);
  return {
    caseId: r.caseId,
    intentId: r.intentId,
    category: cls,
    oldStatus: r.status,
    newStatus: verdict.ok ? "PASS" : "FAIL",
    detail: verdict.detail,
  };
});

const counts = (status: string) => rescored.filter((r) => r.newStatus === status).length;
const summary = {
  methodology: "v2 (re-scored from Phase 05 evidence; not re-run)",
  source: inputPath,
  oldPassReported: data.results.filter((r) => r.status === "PASS").length,
  v2Pass: counts("PASS"),
  v2Fail: counts("FAIL"),
  v2NeedsRerun: counts("NEEDS_RERUN"),
  note: "The Phase 05 run recorded 0 placed orders and many 0-tool-call cases; negative-only expectations had passed vacuously. v2 requires positive evidence per case class.",
};
fs.writeFileSync(outputPath, JSON.stringify({ summary, results: rescored }, null, 2));
console.log(JSON.stringify(summary, null, 2));
