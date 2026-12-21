# Genie baseline evaluation report (Phase 05)

| Field | Value |
|---|---|
| Dataset | twiggy_genie_v1 (official, 40 intents) |
| Repository commit | see `evals/baseline-results.json` → `commitSha` at generation time |
| Provider / model | not called — no API key configured in the build environment |
| Evaluation timestamp | see `generatedAt` in `evals/baseline-results.json` |
| Live inference | **BLOCKED** |

## Outcome

The baseline live benchmark was **not executed**. No LLM provider credential
(`LLM_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`) exists in this
environment, and the harness refuses to fabricate results: all 40 official cases are recorded as
`BLOCKED` with `executed: 0`. There is no task-success number to report, and none is claimed.

## Deterministic baseline (actually executed)

| Suite | Tests | Result |
|---|---|---|
| Phase 01–04 Vitest suites | 135 | passed (before Phase 05 changes) |
| Phase 05 additions: request-constraint persistence, consent audit, invariants | +21 | passed |
| Total Vitest | 156 | passed |
| Playwright (incl. new mobile-overflow and keyboard checks) | 5 | passed |

## What a completed baseline would contain

Once a key is configured: `pnpm eval:genie --output evals/baseline-results.jsonl` runs all 40 official
intents through the real agent with checkpoint/resume, and produces per-case status, constraint
checks, tool calls, latency, tokens and cost fields in the JSON. This baseline file is preserved
unchanged after later improvements (never overwritten with better results).
