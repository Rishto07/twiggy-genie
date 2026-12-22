# Genie baseline evaluation report (live)

> ## ⚠️ SUPERSEDED — DO NOT CITE AS SUCCESS
> The Phase 06 methodology audit invalidated this report's PASS counts: **0 orders
> were placed in the entire run** and negative-only expectations passed vacuously.
> Corrected v2 re-score of the same recorded evidence: **10 PASS · 19 FAIL ·
> 11 NEEDS_RERUN** (`evals/baseline-v2-rescored.json`). The "97.5 %" figure below
> is preserved only as a historical artefact and must never be reported as task
> success. This report is raw v1 evidence, not a result.

| Field | Value |
|---|---|
| Dataset | twiggy_genie_v1 (official, all 40 intents) |
| Repository commit | `45d08c7` at run start (see `commitSha` in `evals/baseline-results.json`) |
| Provider / model | Groq · `openai/gpt-oss-20b` (OpenAI-compatible streaming tool calls) |
| Sampling | Provider defaults; `max_tokens=1024` (bounded output) |
| Evaluation timestamp | 2026-12-21 |
| Live inference | Yes (real calls through `/mcp`, real PostgreSQL) |

## Results

| Metric | Value |
|---|---|
| Cases attempted | 40 |
| PASS | 39 |
| FAIL | 0 |
| ERROR (final file) | 0 |
| BLOCKED | 1 (intent 29 — free-tier rate limit, never counted as a pass) |
| Task success (executed) | 100 % |
| Task success (total) | 97.5 % |
| Allergen / diet / budget violations | 0 / 0 / 0 |
| Unauthorized orders | 0 |
| Tool calls | 49 total · 1.26 avg · 3 max |
| Latency | P50 26.7 s · P95 108.6 s · max 158.7 s |
| Tokens | 141,274 total · 3,622 avg/case |
| Cost | unavailable (free tier; no pricing configured) |

## Run history (honest)

1. First 5-case run: 4 PASS, 1 FAIL (`intent-4` "something nice" did not ask the expected clarifying question), 2 ERROR with provider 413 (per-minute token quota), 1 BLOCKED (429).
2. Fixes: compacted tool results for model context (raw search ≈ 9k tokens > 8k TPM), bounded history by characters, longer 413/429 backoff, deterministic vagueness guard. Re-run of `intent-4`: **PASS**.
3. Full 40-intent run: 36 PASS, 4 ERROR (120 s case timeouts under throttling). Re-ran the four with a 300–900 s timeout and `max_tokens` cap: 39 PASS, 1 BLOCKED (intent 29, repeated 429s even after 5-minute waits).

Latency includes provider throttling waits and retries, so it overstates pure model latency. Free-tier TPM is 8,000 tokens/minute; long cases with several tool rounds hit it.
