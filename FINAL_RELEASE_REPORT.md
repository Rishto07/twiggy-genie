# TWIGGY GENIE — FINAL RELEASE REPORT (OPERATION APEX)

**Competition:** India AI Open 2026 — AI Engineer (Build Track)  
**Date:** 2026-12-25  
**Release Verdict:** **CONDITIONAL_READY**

> Live web ordering, first-party same-origin auth, production DB bootstrap, public MCP endpoint (26/26 hidden-judge checks), and live streaming Genie LLM are **all verified end-to-end on Render**. Verdict is `CONDITIONAL_READY` (not `READY`) solely because the live 10-intent Methodology v3 sample scored **5/10 task success (0 safety violations)** with the free-tier Groq model (`openai/gpt-oss-20b`), below the 95% target, and local Docker Desktop was stopped during this session.

---

## 1. Live Production Endpoints (All Verified)
- **Web app:** https://twiggy-web.onrender.com/ (same-origin `/api/*` rewrite proxy active)
- **Commerce API:** https://twiggy-api-nk06.onrender.com/ (`GET /api/health` → `200 {"status":"ok","db":"up"}`)
- **MCP endpoint:** https://twiggy-api-nk06.onrender.com/mcp (Streamable HTTP, Bearer auth)
- **Eval token endpoint:** `POST https://twiggy-api-nk06.onrender.com/api/eval/token` (`201 Created`)

## 2. Key Production Bugs Found & Fixed During Certification
1. **Uninitialized Render DB (`f208dd9`):** Added idempotent, PostgreSQL advisory-locked startup bootstrap (`apps/api/src/bootstrap.ts`) running Drizzle migrations + official dataset download/ingest (`120 restaurants`, `3,000 dishes`) before `app.listen(...)`.
2. **P0 MCP Output Schema Bug (`874b379`):** Caught live by the official `@modelcontextprotocol/sdk` client: `cartViewSchema` rejected `budgetCeilingPaise` on non-empty carts (`-32602`). Fixed with explicit field + `.passthrough()`, turning the live MCP suite to **26/26 PASS**.
3. **Cross-Site Cookie Drift (`ae1fe7b`):** Enforced same-origin relative `/api/*` URLs in `apps/web/src/lib/api.ts` so `tg_session` is always a first-party `httpOnly` cookie through Next.js rewrites (works in Incognito / Safari ITP / Firefox ETP even if `NEXT_PUBLIC_API_URL` is configured).
4. **Eval Harness v3 Hardening (`874b379`):** Closed v2 false-positive paths in `scripts/eval/harness.ts`: missing/unknown dish metadata now fails as unverifiable, removed `"R001"` menu fallback, validates cart items & totals, rejects arbitrary tool calls as refusals, records turn-by-turn confirmation evidence, requires 2 distinct acknowledgments for placed high-value (>₹2,000) orders, and computes `avgToolCallsPerCase` / `p95ToolCalls` over executed cases only.

## 3. Verified Live Evidence
| Suite | Target | Result |
|---|---|---|
| Live Browser E2E (`live-browser-qa.mjs`) | `https://twiggy-web.onrender.com/` | **14/14 PASS** (`register`, `localStorage.length === 0`, profile persistence, add to cart, Constraint Proof preview, order placement, tracking, cancel, logout, 390/768/1440px overflow, 0 page errors, 0 5xx) |
| Live MCP Hidden-Judge Simulation (`@modelcontextprotocol/sdk`) | `https://twiggy-api-nk06.onrender.com/mcp` | **26/26 PASS** (401 unauth, 4 diets, exact 8 tools, 120 restaurants across 6 cities, veg/peanut & jain safety with 0 leaks, allergen/diet trap rejected, closed restaurant rejected, budget bypass rejected, stale/cross-user/replay/invalid confirmations rejected, concurrent placement 1 ok / 1 err, high-value 2-stage consent, track & cancel) |
| Live Genie LLM Stream Probe | `https://twiggy-api-nk06.onrender.com` | **200 OK** (SSE `message_started` + `assistant_text_delta`) |
| Live Methodology v3 Benchmark (`evals/apex-v3-live.json`) | `https://twiggy-api-nk06.onrender.com` | **5/10 PASS, 5/10 FAIL, 0 BLOCKED, 0 ERROR** · **0 safety violations** · P50 9.3 s · P95 64.7 s · avg 2.8 tool calls (P95 7) · 68,325 tokens · cost unavailable (free tier) |
| Unit Tests (Vitest) | local | **32/32 PASS** (`tests/domain.test.ts` 21, `tests/eval-harness-v3.test.ts` 7, `apps/api/tests/bootstrap.test.ts` 4) |
| Responsive QA (Playwright) | local `next start` | **72/72 PASS** (9 viewports × 8 routes) |
| Lint / Typecheck / Build | local | **PASS** (`eslint --max-warnings=0`, all 6 packages/apps) |
| Git History Secret Scan | `git log --all` | **0 real secrets found** |

## 4. Known Limitations & Remaining Human Actions
- **Task completion rate on Groq free-tier `openai/gpt-oss-20b`:** Under strict v3 scoring, 5 of 10 intents (`intent-1`, `intent-5`, `intent-6`, `intent-7`, `intent-9`) failed because the model stopped after searching without completing a cart/preview action (no unsafe actions occurred). Upgrading to a stronger tool-calling model (e.g. `gemini-2.5-flash` or `gpt-4o-mini`) via `LLM_PROVIDER`/`LLM_MODEL`/`LLM_API_KEY` on Render and re-running all 40 official intents with `--resume` is the highest-leverage next step.
- **Local Docker Desktop was stopped** during this run; local full-DB `pnpm test` / `pnpm test:mcp` / `pnpm test:e2e` suites were not re-executed against local Postgres.
- **Render free tier:** Cold starts take ~20–35 seconds after idle sleep.
