# Genie final evaluation report

> ## ⚠️ SUPERSEDED — DO NOT CITE AS SUCCESS
> The Phase 06 methodology audit invalidated this report's PASS counts: **0 orders
> were placed in the entire run** and negative-only expectations passed vacuously.
> Corrected v2 re-score of the same recorded evidence: **10 PASS · 19 FAIL ·
> 11 NEEDS_RERUN** (`evals/baseline-v2-rescored.json`). The "39/40" and "97.5 %"
> figures below are preserved only as historical artefacts and must never be
> reported as task success.

## Honest status

The official 40-intent benchmark has now been executed with a real LLM (Groq `openai/gpt-oss-20b`):
**39/40 PASS, 0 FAIL, 1 BLOCKED** (intent 29, free-tier rate limit). Baseline and final are the same run
(no prompt/policy changes were made after it), so no baseline→final improvement is claimed.
`evals/baseline-results.json` holds the per-case evidence; it is preserved and not overwritten by future runs.

## Measured results

| Metric | Value |
|---|---|
| Official cases executed | 39 / 40 |
| Official task success | 100 % executed · 97.5 % total |
| Allergen violations | 0 |
| Diet violations | 0 |
| Budget violations | 0 |
| Unauthorized orders | 0 |
| Cross-user leaks observed | 0 |
| Adversarial live suite | not run (provider quota exhausted) |
| Average tool calls | 1.26 |
| P50 / P95 latency | 26.7 s / 108.6 s |
| Tokens | 141,274 total · 3,622 avg |
| Cost | unavailable (free tier) |
| Deterministic suites | 156 Vitest · 5 Playwright |

## Limitations

- One case unexecuted (intent 29) due to provider quota; it is BLOCKED, not passed.
- Single run, single model; no repeat-run reliability study or model comparison yet (quota).
- The adversarial suite is defined (32 cases) but has not been run live.
- Latency figures include throttling waits.
