# Genie final evaluation report (Phase 05)

## Honest status

**Live natural-language evaluation: BLOCKED (0/40 executed).** No LLM provider key was available in
this environment, so neither the baseline nor a final live benchmark could run. `evals/final-results.json`
therefore mirrors the blocked baseline; this is a limitation, not a result.

## Measured (actually executed) results

| Metric | Value |
|---|---|
| Official cases executed | 0 / 40 (BLOCKED) |
| Official task success | not measured |
| Allergen violations (live) | not measured |
| Diet violations (live) | not measured |
| Budget violations (live) | not measured |
| Unauthorized orders (live) | not measured |
| Adversarial live cases passed | 0 / 32 executed (BLOCKED); all 32 have mapped deterministic coverage |
| Average tool calls per case (live) | not measured |
| P50 / P95 latency (live) | not measured |
| Token usage / cost | unavailable (no provider calls) |
| Vitest (deterministic, real DB + MCP) | **156 passed** |
| Playwright (real browser) | **5 passed** |

## What did change and is proven deterministically

- Request-constraint persistence extended from budget to diet / request-only allergens / ETA / spice,
  persisted across turns and clamped into tool arguments (tests: constraint contexts survive a later
  turn without the phrase, and a search cannot return an excluded dish).
- Achievable checkout ETA is revalidated against the request ceiling; a violating preview retains no
  confirmation (`ETA_EXCEEDED`).
- Unified pending-reply classifier; 8 authorization-message negatives all fail to place (tested).
- Invariant suite over real transactions (ownership, totals, single confirmation per order, no partial
  cart mutation under randomized operations, budget ceiling defense-in-depth, 5-way concurrent placement).
- Three real bugs found and fixed: time-as-money budget parsing, dropped ETA-violation flag, mobile
  horizontal overflow.

## Reproduce

```bash
pnpm test                 # 156 deterministic tests (real PostgreSQL)
pnpm test:e2e             # 5 browser tests (API + web running)
LLM_API_KEY=… pnpm eval:genie --concurrency 2 --resume
LLM_API_KEY=… pnpm eval:genie:adversarial
```
