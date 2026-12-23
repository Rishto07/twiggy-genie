# TWIGGY GENIE — PROJECT OLYMPUS RELEASE REPORT

**Date:** 2026-12-22 · **Repository:** `github.com/Rishto07/twiggy-genie` · **Branch:** `arena/69c1f5ab-twiggy-genie` (8 commits over base `17f2491`)
**Verdict:** production-quality deterministic core shipped and measured; live-LLM evaluation and production deployment are honestly labelled below.

## Status definitions (used throughout)

| Label | Meaning |
|-------|---------|
| **IMPLEMENTED AND VERIFIED** | Code exists and a measured, reproducible check proves it (test run, contract check, or recorded evidence with a passing mechanism test). |
| **IMPLEMENTED BUT UNVERIFIED** | Code exists; the check that would prove it could not run in this environment (browser, network, hardware). |
| **BLOCKED** | Cannot be completed here for a stated reason (no provider key; no cloud credentials/egress). Never faked. |
| **DEFERRED** | Deliberately out of scope for this release with a stated successor. |

---

## 1. Non-negotiable compliance

| Requirement | Status | Evidence |
|-------------|--------|----------|
| Exact `POST /api/eval/token` → `{"token":"..."}` | **IMPLEMENTED AND VERIFIED** | contract tests in `apps/api/tests/*`; post-deploy curl recipe in `docs/DEPLOYMENT.md` |
| The 8 MCP tool names unchanged (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) | **IMPLEMENTED AND VERIFIED** | listTools-first sweep over all 8 tools with output-schema validation active (`docs/MCP-EVIDENCE.md`, 2026-12-22 section); `mcp.test.ts` + `mcp-hidden-sim.test.ts` listTools-first |
| 120 restaurants / 3,000 dishes / 40 official intents, original IDs preserved | **IMPLEMENTED AND VERIFIED** | ingestion upserts by original ids (`R001–R120`, `D0001–D3000`); health contract reports counts; official cases loaded by original `intentId` |
| Official expected outcomes never altered to improve scores | **IMPLEMENTED AND VERIFIED** | official case files untouched this release; v2 re-score changed only the *scoring methodology*, not the expectations (`evals/baseline-v2-rescored.json`) |
| No fabricated metrics — measured results only | **IMPLEMENTED AND VERIFIED** | all numbers in §4 are from executed runs; anti-fabrication guard test (`tests/adversarial-catalog.test.ts`) asserts 0 recorded live passes without a run; superseded banners on v1 reports |
| Historical 39/40 = 97.5% never claimed as success | **IMPLEMENTED AND VERIFIED** | README/WALKTHROUGH/GENIE rewritten; `evals/baseline-report.md` + `evals/final-report.md` carry SUPERSEDED banners; corrected headline is **10 PASS · 19 FAIL · 11 NEEDS_RERUN · 0 orders** |
| Free-tier hosting; no DB credentials exposed; no privileged bootstrap endpoint | **IMPLEMENTED AND VERIFIED** | `docs/DEPLOYMENT.md` free-tier-first; `.env`/`.localpg` git-ignored; bootstrap runs in-process only (`apps/api/src/bootstrap.ts`) |
| Dataset files not committed | **IMPLEMENTED AND VERIFIED** | `data/raw/` git-ignored; only a local mirror path is used |
| No backdated commits; genuine history | **IMPLEMENTED AND VERIFIED** | 8 chronological commits listed in §6 |
| Health checks distinguish process / DB reachable / DB initialized / app ready | **IMPLEMENTED AND VERIFIED** | four-state `/api/health` (`apps/api/src/app.ts`) with exact body table in `docs/DEPLOYMENT.md` |

---

## 2. Feature status by priority

### P0 — Recovery & correctness (all four done)

| Feature | Status | Evidence |
|---------|--------|----------|
| Recover/verify prod DB path: idempotent in-process bootstrap (migrate + ingest from `DATA_DIR` or official zip), `BOOTSTRAP_DB=off`, health distinguishes 4 states | **IMPLEMENTED AND VERIFIED** | `bootstrap.test.ts` (incl. zip rejection of malformed archives, `allowDownload:false` hermetic path); `f641c9a` |
| Correct eval methodology: ORACLE evaluator suite proving v2 scoring (no-op fails all 40; unsafe detected per class; positive passes; vacuous-pass regression asserted) | **IMPLEMENTED AND VERIFIED** | `tests/evaluator-validation.test.ts` 16/16 + `evaluator-fixtures.test.ts` 5/5; `3e620fa` |
| Repair agent failures: MCP output-schema bug (`.passthrough()` on `cartViewSchema`), listTools-first coverage on all 8 tools, `compactForModel` error preservation, `shrinkToFit` halving | **IMPLEMENTED AND VERIFIED** | `3e620fa`; Inspector 2.13.0 prod-build sweep in `docs/MCP-EVIDENCE.md`; replay → `CONFIRMATION_CONSUMED` etc. |
| Verify public MCP surface | **IMPLEMENTED BUT UNVERIFIED** (public URL) / **IMPLEMENTED AND VERIFIED** (local prod build) | local prod-build verification measured; production URL reachability **REQUIRES HUMAN ACTION** (sandbox egress blocked) |
| Honest homepage/profile copy | **IMPLEMENTED AND VERIFIED** | `1caa6b1`; web typecheck + `next build` OK |

### P1 — Intelligence & experience

| Feature | Status | Evidence |
|---------|--------|----------|
| "APOLLO" intent engine — deterministic intent handling: constraint extraction (budget/allergens/diet/ETA/spice, Hinglish-aware), ask-vs-act routing, clarification guards, consent classification | **IMPLEMENTED AND VERIFIED** as functionality (`apps/api/src/genie/policy.ts` + agent guards, `docs/ASK-VS-ACT.md`, 14-row regression suite). *No module carries the APOLLO name; adopting that name is* **DEFERRED** | `ask-vs-act.test.ts` 14/14, `policy-hinglish.test.ts`, `genie.test.ts` |
| ATLAS ranking (`sort=atlas`, transparent weights + `why` strings, stable ties) | **IMPLEMENTED AND VERIFIED** | `atlas-explorer.test.ts` (determinism + why-present), `94f9d19` |
| ATLAS safe trade-off explorer (`GET /api/alternatives`, MCP add-failure enrichment, empty-list-not-relaxed guarantee) | **IMPLEMENTED AND VERIFIED** | `atlas-explorer.test.ts` 7/7 |
| Constraint Proof — trivalent backend-derived proof on cart + preview; request-only allergen/diet enforced at add + preview; unknown metadata never "safe" | **IMPLEMENTED AND VERIFIED** | `constraint-proof.test.ts` 8/8; `98e4a2d` |
| Premium UI — rewritten homepage, profile, cart proof chips, Genie cart panel | **IMPLEMENTED AND VERIFIED** (typecheck + production build) / **IMPLEMENTED BUT UNVERIFIED** (visual rendering — no browser in sandbox) | `apps/web` tsc + `next build` OK; Playwright browser download blocked |
| End-to-end demo flow (conversation → preview → consent → order → tracking) | **IMPLEMENTED AND VERIFIED** deterministically (mock-model + real MCP/DB; 229 tests) / **IMPLEMENTED BUT UNVERIFIED** in a real browser (`tests/e2e` env-blocked) / live-LLM demo **BLOCKED** (no key) | `genie.test.ts`, `docs/DEMO.md`, `docs/WALKTHROUGH.md` |

### P2 — Localization, voice, memory, tracking

| Feature | Status | Evidence |
|---------|--------|----------|
| Hinglish normalisation + guards (budget/allergen/diet/ETA/quantity/consent phrases) | **IMPLEMENTED AND VERIFIED** deterministically; historical live 5/6 (`evals/hinglish-results.json`, consent failed safe) — new live run **BLOCKED** | `policy-hinglish.test.ts` |
| Voice input (Web Speech API, editable transcript, TTS controls) | **IMPLEMENTED BUT UNVERIFIED** (real-mic/browser behaviour cannot be exercised here) | `apps/web` voice controls; walkthrough §Phase 06 |
| Preference memory (own-history only, inspectable, disableable, "order my usual" revalidation) | **IMPLEMENTED AND VERIFIED** | `genie.test.ts` memory tests |
| Live order tracking (SSE over persisted simulator states, terminal end, cross-user 404) | **IMPLEMENTED AND VERIFIED** | `genie.test.ts` SSE test |

### P3 — Performance, docs, walkthrough

| Feature | Status | Evidence |
|---------|--------|----------|
| Documentation suite (README, MCP, GENIE, DEPLOYMENT, WALKTHROUGH, ASK-VS-ACT, DEMO, MCP-EVIDENCE) refreshed for this release | **IMPLEMENTED AND VERIFIED** | `ee0b178`, `d4fe815`, this report |
| Walkthrough Q&A accurate incl. corrected evaluation story | **IMPLEMENTED AND VERIFIED** | `docs/WALKTHROUGH.md` |
| Adversarial catalog ≥30 with explicit deterministic/live split | **IMPLEMENTED AND VERIFIED** | 32 cases; `evals/ADVERSARIAL-CATALOG.md`; `tests/adversarial-catalog.test.ts` 4/4 |
| Performance tuning / benchmarks | **DEFERRED** — no perf budget was defined and no load harness exists; not claimed anywhere | — |

---

## 3. Deployment & live evaluation (human-owned)

| Item | Status |
|------|--------|
| Code pushed to GitHub | **IMPLEMENTED AND VERIFIED** (this branch; push performed) |
| Production deploy (Render Blueprint / Docker host) | **REQUIRES HUMAN ACTION** — no cloud credentials in this environment; step-by-step in `docs/DEPLOYMENT.md` |
| Post-deploy verification (health 200 with 120/3000, eval token contract, MCP listTools, web) | **REQUIRES HUMAN ACTION** — exact commands in `docs/DEPLOYMENT.md`; production URLs unreachable from sandbox (measured: 000/empty) |
| Live-LLM evaluation (official v2 run, adversarial live suite, live demo) | **BLOCKED** — no provider key was supplied for this release (user decision). Nothing live is claimed; `evals/*.json` record `liveInference: false` with `blocked` counts |
| Playwright e2e in browser | **BLOCKED** — browser CDN unreachable from sandbox; runs are human/CI-only |

---

## 4. Measured results (this release, executed)

```
pnpm test        229/229 tests · 15 files · ~64 s   (all PASS)
pnpm lint        0 errors (eslint --max-warnings=0)
pnpm typecheck   0 errors
apps/api build   tsc OK
apps/web build   tsc + next build OK (11/11 static pages)
```

Test inventory (15 files): `integration`, `bootstrap`, `commerce`, `invariants`, `genie`,
`evaluator-fixtures`, `mcp`, `mcp-hidden-sim`, `constraint-proof`, `atlas-explorer`,
`ask-vs-act`, `policy-hinglish` (apps/api) · `domain`, `evaluator-validation`,
`adversarial-catalog` (root).

**Evaluation headline (corrected methodology):** **10 PASS · 19 FAIL · 11 NEEDS_RERUN · 0 orders
placed** — `evals/baseline-v2-rescored.json`. This is a re-score of historical evidence, not a new
run. A fresh v2 live run is the next evaluation step and is **BLOCKED** on a provider key.

**Superseded:** the v1 "39/40 = 97.5%" figure (invalid: vacuous scoring, 0 orders) — preserved only
under SUPERSEDED banners in `evals/baseline-report.md` / `evals/final-report.md`.

---

## 5. Risk register (honest)

| Risk | Mitigation / status |
|------|---------------------|
| Free-tier DB/host sleeps or loses data | `render.yaml` notes; idempotent bootstrap re-runs on boot; **REQUIRES HUMAN ACTION** to verify chosen plan |
| Model prompt-injection via catalogue text | descriptions never forwarded to the model; server-side enforcement + injection tests |
| Confirmation theft / replay | SHA-256-at-rest tokens, AES-256-GCM in conversation state, single-use + TTL + cart/profile/address hash binding, cross-user tests |
| Silent constraint relaxation | hard filters in search/add/preview, Constraint Proof trivalence, ATLAS empty-list guarantee, never-relax rows in ask-vs-act table |
| Metric inflation | ORACLE evaluator suite + anti-fabrication catalog guard + superseded banners |

---

## 6. Commits on this branch (chronological, not backdated)

| Commit | Content |
|--------|---------|
| `f641c9a` | P0: idempotent production DB bootstrap + readiness-distinguishing `/api/health` |
| `3e620fa` | P0: fix MCP output-schema validation bug; ORACLE evaluator validation suite |
| `1caa6b1` | P0: honest homepage/profile copy; MCP Inspector re-verification evidence |
| `98e4a2d` | P1: Constraint Proof (backend-derived cart/checkout verification) |
| `94f9d19` | P1: ATLAS ranking + safe trade-off explorer |
| `d4fe815` | P1: ask-vs-act decision table + regression suite |
| `6a20b85` | Adversarial catalog ≥30 with deterministic/live split |
| `ee0b178` | Deployment/walkthrough refresh; purge invalid 97.5% claims |

---

## 7. Recommended next steps (in order)

1. **Human:** deploy via `docs/DEPLOYMENT.md` and run the post-deploy verification script (REQUIRES HUMAN ACTION).
2. **When a provider key is available:** run `pnpm eval:genie` (official, v2 methodology) and `pnpm eval:genie:adversarial` to convert BLOCKED live columns into measured results; update this report's §4 with the new numbers only after the run.
3. Optional: adopt the APOLLO name for the intent engine or drop it from external materials (naming DEFERRED).
4. Optional: browser pass on premium-visual polish (Playwright/CI with network).
