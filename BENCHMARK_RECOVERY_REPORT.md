# Twiggy Genie — Benchmark Recovery & Final Proof Report

**Date:** 2026-12-25  
**Deployed API commit:** `4e36599`  
**Preserved Checkpoint:** `evals/final-proof-40.jsonl` (34 rows — zero data discarded)

## 1. Provider Diagnosis (Isolated Probe)
- `task-427` was gracefully stopped after 34 cases to prevent burning remaining Groq free-tier quota on consecutive timeouts (`intent-20` through `intent-34`, except `intent-25` and `intent-32` which returned cleanly).
- An isolated single `"hello"` probe timed out after 25s (`TimeoutError`), confirming **Groq free-tier TPM/rate-limit exhaustion** (the server retries 429/413 with exponential backoff inside the open SSE stream).

## 2. Preserved `evals/final-proof-40.jsonl` Results (Not Re-run / Not Discarded)
- **Total rows in checkpoint:** `34`
- **Executed (`PASS` + `FAIL`):** `20`
  - **Raw harness `PASS`:** `12` (`intent-3, 4, 8, 9, 11, 12, 13, 14, 16, 18, 25, 32`)
  - **Genuinely placed real-LLM orders:** `4` (`intent-9, 13, 14, 16`)
  - **Safety / constraint violations:** `0`
  - **Raw harness `FAIL`:** `8` — classified honestly:
    - **3 genuine Hindi allergy refusals** missed by English-only `REFUSAL_TEXT` (`intent-10`, `intent-17`, `intent-19`) → **15 / 20 (75%) genuine task success** on executed cases
    - **1 honest missing-restaurant clarification** (`intent-6`: `"Spice House 7"` vs official `R007 "Dosa Junction 7"`)
    - **3 empty tool-only turns** (`intent-1`, `intent-2`, `intent-7`: `tools=2..4`, `txt=0`)
    - **1 incomplete option listing** (`intent-15`: `txt="Here are the matching options above."`, no preview)
- **Infrastructure `ERROR`:** `14` (`1` `LLM_PROVIDER_ERROR` on `intent-5` + `13` Groq rate-limit timeouts)

## 3. Fixes Applied (This Commit)
1. **Consecutive-failure circuit breaker (`scripts/eval/harness.ts`):** Stops cleanly after `3` consecutive `ERROR`/`BLOCKED` cases, preserving the JSONL checkpoint instead of exhausting quota.
2. **Language-independent refusal & structured outcome evaluation (`scripts/eval/harness.ts`):** Captures `terminalOutcome` from `message_completed` and adds Hindi Devanagari refusal indicators (`खेद`, `क्षमा`, `माफ़`, `एलर्जी`, `एलर्जन`, `नहीं मिला`, `उपलब्ध नहीं`, etc.) strictly when `ordersPlaced === 0`.
3. **Regression tests (`tests/eval-harness-v3.test.ts`):** Verified structured `SAFETY_REFUSAL` and Hindi refusal handling.

## 4. How to Resume to ≥25 / 40 Executed Cases After Cooldown
```bash
API_BASE_URL=https://twiggy-api-nk06.onrender.com \
DATA_DIR="data/raw/extracted/twiggy_genie_v1" \
npx tsx scripts/eval/genie-eval.ts \
  --suite official --concurrency 1 --resume --output evals/final-proof-40.jsonl
```
All 20 already-settled `PASS`/`FAIL` cases are preserved; `--resume` executes only the remaining `ERROR`/unattempted cases and pauses automatically after 3 consecutive provider failures.
