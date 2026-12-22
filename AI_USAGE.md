# AI usage disclosure

Phase 01 of Twiggy Genie was implemented with AI coding assistance under human direction.
This file records that honestly. **No human review is claimed where none has happened.**

## Tool / model

- Muse Ember 1.1 Free, via the OpenCode desktop harness — used on 2026-12-21 for this session.
- Local tooling executed by the agent: Node/pnpm, Docker Compose (PostgreSQL 16), Drizzle Kit, Vitest,
  ESLint, TypeScript, Next.js build, `gh` CLI (auth check only; no repository was published by the agent).

## Tasks performed with AI assistance

| Task | Generated implementation | Human verification still required |
|---|---|---|
| Workspace inspection & dataset profiling | Counts/distributions, injection-template identification (R007…R118), discrepancy notes (`docs/DATASET.md`) | Confirm the injection list against the raw files yourself before quoting it in a walkthrough |
| Monorepo scaffold (pnpm workspaces, packages) | `package.json`, tsconfigs, `docker-compose.yml`, `.gitignore`, CI workflow | Review dependency versions in `pnpm-lock.yaml` |
| Database schema & migrations | Drizzle schema (users/profiles/allergens/addresses/tokens/catalogue/cart/order/conversation tables), generated migration `0000_…` | Read the migration SQL; confirm constraints match intent |
| Ingestion engine | `packages/database/src/ingest.ts`, `scripts/ingest`, verified runs (120/120, 3,000/3,000, idempotent re-run) | Re-run locally after downloading the dataset; check `data/ingestion-report.json` |
| Deterministic domain | Diet/allergen/budget/ownership/availability rules in `packages/domain` + unit tests | Challenge the allergen-unknown policy and quantity caps |
| API (Fastify) | Auth (Argon2id, hashed expiring/revocable tokens), profile, addresses, health, `POST /api/eval/token` | Security-review auth/rate-limit choices; confirm token TTLs for judge sessions |
| Web (Next.js) | Register/login/profile pages, warm-cream/tangerine styling, loading/error states | Visual QA on a phone + keyboard-only pass |
| Tests | 34 tests (13 domain unit + 21 API/integration vs real `twiggy_test` DB), all reported passing from actual runs | Re-run `pnpm test` locally; add Playwright e2e in later phases |
| Docs | `README.md`, `ARCHITECTURE.md`, `docs/DATASET.md`, this file | Must be read/corrected by the human author; statements about "verified" refer to the agent's executed commands in this session |

## Known limitations of the AI-generated implementation

- `pnpm build` (all-in-one) was observed to terminate silently once on this machine; building packages+API and web
  separately succeeded. Treat the combined script cautiously and verify in CI.
- Web stores the bearer token in `localStorage` — flagged in `README.md`/`ARCHITECTURE.md` as demo-grade.
- CORS is permissive for local judging convenience.
- Eval-token allergen validation accepts plausible allergen names beyond the dataset's seven (normalised);
  truly exotic names are normalised rather than rejected. Revisit if judges expect a closed allergen list.
- No Playwright e2e yet; no load/performance testing was performed.
- The agent did **not** create the GitHub repository or push code (see Phase 01 report for the manual commands).

## Phase 02 addendum (2026-12-21, same session/model)

| Task | Generated implementation | Human verification still required |
|---|---|---|
| Commerce services (`apps/api/src/commerce/`) | Catalogue search/menu, cart, Sentinel safety gate, pricing/ETA in domain, preview/confirm/place checkout, lifecycle simulator + cancellation | Review ETA assumptions (25 km/h, city centroids), cancellation policy, and the `is_open`-only availability interpretation |
| Migration `0001` | Order status enum→text+CHECK (adds `accepted`; transactional-migration constraint), confirmation secrets/bindings, `expected_delivery_at` | Read `0001_fair_marvel_zombies.sql` |
| Web commerce UI | `/restaurants`, `/restaurants/[id]`, `/cart`, `/orders`, `/orders/[id]` pages on the Phase 01 design | Visual/keyboard QA |
| Tests | 44 new tests (78 total) incl. concurrency (duplicate placement, cancel race), expiry/staleness, injections; 1 Playwright e2e (real Chromium, real dataset) | Re-run `pnpm test` and `pnpm test:e2e` locally |
| Combined-build anomaly (Phase 01) | Re-ran `pnpm build` at Phase 02 baseline: passed in ~29s; earlier silent exit not reproduced — treated as transient tool/host issue. Separately, GitHub Actions run for Phase 01 **failed** (pnpm version duplicated between action config and `packageManager`); fixed in commit `fa3e83b`, after which CI went fully green (lint/typecheck/migrate/test/build) | None — observed green |

Executed for Phase 02: baseline tests (34) → build anomaly re-check → migration on dev+test DBs → ingestion
unchanged (120/3,000) → `pnpm test` (78) → lint → typecheck → `pnpm build` → live API flow on the real dataset
(eval token → menu → search → add → reject non-veg → preview → place → track → cancel) → web HTTP 200s →
Playwright e2e (1 passed, after installing the matching Chromium headless shell).

## Phase 03 addendum (2026-12-21, same session/model)

| Task | Generated implementation | Human verification still required |
|---|---|---|
| MCP gateway (official SDK 1.32.3) | Stateless Streamable HTTP at `/mcp`, per-request authenticated `McpServer`, 8 typed tools (snake_case), structured outputs, coded `isError` results | Verify against your judge clients; Claude/Cursor untested here |
| Reusable client | `apps/api/src/mcp/client.ts` (`TwiggyMcpClient`) for Phase 04 + tests | Review timeout/meta handling |
| Tests | 22 MCP integration/adversarial/cross-interface + 18 hidden-test-simulation scenarios, all over real HTTP + real Postgres; Inspector 2.13.0 CLI sequence recorded in `docs/MCP-EVIDENCE.md` | Re-run `pnpm test:mcp`; try Inspector yourself |
| Interoperability bug found & fixed | SDK clients validate present `structuredContent` even on `isError`, mangling commerce codes → errors now carried as JSON text only; client parses them back. Also fixed stale-server confusion during smoke (port owner) | — |

Executed for Phase 03: baseline `pnpm test` (78) → SDK install/inspection → live SDK-client smoke on the
real dataset → `pnpm test:mcp` (40 new) → full `pnpm test` → lint/typecheck/build → Inspector CLI
tools/list + search/add/preview/place/track + rejected non-veg add → CI watched green.

## Phase 04 addendum (2026-12-21, same session/model)

| Task | Generated implementation | Human verification still required |
|---|---|---|
| Genie agent backend | Provider abstraction (OpenAI-compat streaming), deterministic policy (budget/consent/ambiguity), agent loop over real MCP, consent controller with encrypted pending tokens, SSE routes | Configure a real LLM key and run `scripts/eval/genie-eval.ts`; review provider defaults |
| Budget persistence strengthening | `carts.budget_ceiling_paise` (migration 0002) enforced at add/set/preview/place across REST+MCP+Genie | Confirm per-dish vs total semantics match judge expectations |
| Cookie browser sessions | httpOnly `tg_session` + CSRF header; bearer/MCP unchanged | Test on your deployment domain/TLS; consider BFF later |
| Frontend `/genie` | 3-column UI: conversations, streaming chat + tool trace + recommendation cards + preview/confirm, live cart | Visual/keyboard/mobile QA |
| Tests | 17 mock-model agent tests (real MCP+DB) incl. double-click, HV two-stage, stale/expired, cross-user/conv, injection-following model; E2E updated to cookie register flow + no-LLM honesty test | Live-LLM runs still needed |

Failures found by tests and fixed in-phase: confirmation token leaked into `tool_completed` SSE events
(sanitised at emit); high-value affirmative phrasing not classified (policy regex extended); id-less
`cancel_order` impossible under MCP schema (moved to deterministic controller resolution); CORS preflight
missing PATCH and hijacked SSE responses lacking CORS headers (both fixed, E2E-verified).
**Live NL evaluation was NOT executed: no LLM API key exists in this environment** (`evals/genie-results.json`
records BLOCKED, executed=0). Executed: full Vitest (135), lint, typecheck, build, Playwright (2).

## Phase 05 addendum (2026-12-21, same session/model)

| Task | Generated implementation | Human verification still required |
|---|---|---|
| Constraint persistence | Deterministic extraction/merge of diet, request allergens, ETA, spice; persisted per conversation; clamped into tool args; ETA revalidation at cart/preview | Review interpretation of "under ₹X" (total) vs per-dish |
| Consent audit | Unified `classifyPendingReply`; 8 negative/ambiguous authorization messages tested; cart/profile changes invalidate | Extend with more paraphrases |
| Invariants | `apps/api/tests/invariants.test.ts` (ownership, totals, single consumption, no partial mutation, ceiling tamper, 5-way concurrency) | Review the seeded random property test |
| Eval harness | `scripts/eval/harness.ts`, `genie-eval.ts`, `adversarial-cases.ts` (32 cases), `pnpm eval:genie[:adversarial]`, checkpoint/resume/backoff/concurrency, PASS/FAIL/BLOCKED/ERROR, latency percentiles | Needs a provider key to execute live |
| Reports | `evals/baseline-report.md`, `final-report.md`, `failure-analysis.md`, BLOCKED JSON artifacts, README measured summary, `docs/WALKTHROUGH.md` | Confirm no metric overstated |
| Live LLM evaluation | **NOT executed** — no provider key in this environment; recorded as BLOCKED (0/40, 0/32) | Supply key and run |

## Phase 05 live run addendum (real provider configured)

Executed with Groq `openai/gpt-oss-20b`: tool-calling smoke test (streamed args, sequential calls, usage),
5-intent run (4 PASS, 1 FAIL: intent-4 vague request), fixes (tool-result compaction, char-bounded history,
413/429 backoff, `max_tokens` cap, deterministic vagueness guard), intent-4 re-run PASS, full 40-intent run
→ **39 PASS, 0 FAIL, 1 BLOCKED (rate limit)**. Human verification still required: confirm the guard does
not over-ask on natural vague-but-actionable phrasing, and re-run the adversarial suite when quota allows.
No mock-model result is used as live evidence; the mock suite remains labelled as mechanism tests.

## Phase 06 addendum (2026-12-22, same session/model)

| Task | Generated implementation | Human verification still required |
|---|---|---|
| Methodology audit | v2 scoring (positive evidence per case class) + `scripts/eval/rescore.ts`; same Phase 05 evidence re-scores 10 PASS / 19 FAIL / 11 NEEDS_RERUN (old 39 preserved) | Agree with the v2 interpretation; a fresh v2 live run is needed |
| Hinglish | Normalisation + Hindi/Devanagari digits, budget/allergen/diet/ETA/spice/quantity/consent parsing, 7 unit tests, 6 live LLM scenarios (5 PASS, 1 safe non-placement) | Native-speaker review of phrasings |
| Live tracking | Authenticated SSE `/api/orders/:id/events` (ownership-scoped, restart-safe) + UI subscription, tested |
| Preference memory | "order my usual" rebuilds last order via MCP with revalidation, inspectable/disableable derived preferences (`/api/preferences/derived`), migration 0003 | Review the revalidation UX |
| Voice | Web Speech API input (editable transcript, stop/cancel, no auto-send), optional TTS, honest unsupported fallback; browser fallback test passes | Real-microphone test in Chrome |
| Deployment | `Dockerfile.api`, `Dockerfile.web`, `render.yaml`, `docs/DEPLOYMENT.md` | **Public deployment was NOT performed**: no hosting credentials exist here; a human must deploy |

Executed this phase: baseline Vitest, 168 Vitest final, lint, typecheck, build, 5 Playwright passed (+1 skipped
because an LLM is configured), live Hinglish eval (5/6), SSE tracking test, deployed-endpoint tests **not possible**.

## What was actually executed (not merely written)

`pnpm install` · Docker PostgreSQL up · migrations on `twiggy` + `twiggy_test` · dataset ingestion ×2 (idempotent)
· `pnpm test` (Vitest, real DB) · `pnpm lint` · `pnpm typecheck` · API `tsc` build · Next.js production build ·
live API smoke test (health + eval token + `/api/auth/me`) · web smoke test (HTTP 200).
