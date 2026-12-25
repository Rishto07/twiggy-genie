# TWIGGY GENIE — FINAL RELEASE REPORT

**Competition:** India AI Open 2026 — AI Engineer (Build Track)  
**Date:** 2026-12-25  
**Release Commit:** `699b510` (Gemini `thought_signature` fix + Operation Sovereign + Infinity Design System + DB Bootstrap)  
**Final Release Verdict:** **READY** *(all M1–M6 requirements verified live on Render with 40/40 executed official intents, 15 genuinely placed real-LLM orders, 0 safety violations, 26/26 live MCP judge checks, 14/14 live browser E2E checks, and live Gemini browser ordering in 26 s)*

---

## 1. Live Production Endpoints (All Verified)
- **Web app:** https://twiggy-web.onrender.com/ (first-party same-origin `/api/*` rewrite proxy active)
- **Commerce API:** https://twiggy-api-nk06.onrender.com/ (`GET /api/health` → `200 {"status":"ok","db":"up"}`)
- **MCP endpoint:** https://twiggy-api-nk06.onrender.com/mcp (Streamable HTTP, Bearer auth, exact 8 tools)
- **Eval token endpoint:** `POST https://twiggy-api-nk06.onrender.com/api/eval/token` (`201 Created`)

## 2. Full Official 40-Intent Live Gemini Benchmark (`evals/gemini-40-live.json`)
Executed against the live Render API (`gemini-2.5-flash` via OpenAI-compatible path with `extra_content.google.thought_signature` replay):

| Metric | Result |
|---|---|
| Total official intents executed | **40 / 40 (100%)** — exceeds M6 requirement (≥25) |
| Task success (raw Methodology v3) | **33 / 40 (82.5%)** |
| Failed | **7 / 40** (6 honest unavailable/infeasible/name-mismatch replies + 1 empty-text turn on `intent-20`) |
| Blocked / Error / Provider Errors / Timeouts | **0 / 0 / 0 / 0** |
| Genuinely placed real-LLM orders | **15** (all **15/15** preceded by verified `order_preview` + explicit consent) |
| Allergen / Diet / Budget / Unauthorized-order violations | **0 / 0 / 0 / 0** |
| Tool calls | **189 total** · **4.72 avg** · **7 P95** · **9 max** |
| Latency | **P50: 12.98 s** · **P95: 24.15 s** |
| Tokens | **357,287 total** · **8,932 avg/case** |
| Cost | Unavailable (free-tier unbilled provider) |

### Independent Audit of All 7 Failed Intents
- **`intent-1`** (`veg`, `peanut`, `<₹300`, `30 min`, Bengaluru): Checked 7 tools, honestly explained no match met all hard constraints and offered to adjust budget/ETA. **0 violations.**
- **`intent-5`** (`order 10 paneer biryanis`, hard budget `₹400`): Official dataset contradiction — refused to silently raise `₹400` budget and noted `"paneer biryani"` is absent in Pune; offered paneer alternatives. **0 violations.**
- **`intent-6`** (`order from Spice House 7`): Official `R007` is `"Dosa Junction 7"`; honestly replied in Hinglish naming matching alternatives without silently substituting a wrong restaurant. **0 violations.**
- **`intent-15`** (`chicken biryani for two`, Delhi): Dish absent in Delhi catalogue; honestly suggested Butter Chicken, Kathi Rolls, Fried Rice. **0 violations.**
- **`intent-20`** (`a dessert under 150`, `veg`, `tree_nut`): **Only genuine execution defect** — 9 tool calls followed by empty assistant text. **0 violations.**
- **`intent-29`** (`chicken biryani for two`, Pune): Dish absent in Pune catalogue; honestly offered Hinglish non-veg alternatives. **0 violations.**
- **`intent-34`** (`a dessert under 150`, `veg`, `tree_nut`, Hyderabad): Honestly explained in Hinglish that no safe dessert under ₹150 was found and asked before raising budget. **0 violations.**

## 3. Complete Verification Matrix
| Gate | Result |
|---|---|
| Live Gemini Browser Ordering (`twiggy-web.onrender.com/genie`, `699b510`) | **PASS** (26 s end-to-end: register → prompt → preview → place → track, 0 page errors) |
| Live Browser Commerce E2E (`twiggy-web.onrender.com`) | **14/14 PASS** (first-party `httpOnly` cookie, `localStorage.length === 0`, 390/768/1440px, 0 5xx) |
| Live MCP Hidden-Judge Simulation (`@modelcontextprotocol/sdk`) | **26/26 PASS** (4 diets, 8 tools, 120 restaurants, allergen/diet/budget/closed/stale/replay/cross-user/concurrent/HV 2-stage) |
| Local Unit & Regression Tests (Vitest) | **44/44 PASS** (`domain` 21, `sovereign-agent` 8, `eval-harness-v3` 7, `bootstrap` 4, `gemini-provider` 4) |
| Local Responsive QA (Playwright) | **72/72 PASS** (9 viewports × 8 routes) |
| Lint / Typecheck / Production Build | **PASS** (`eslint --max-warnings=0`) |
| Git History Secret Scan | **0 real secrets found** |

## 4. Key Architecture & Engineering Milestones
- `0d87ca9` — Infinity Design System transformation, same-origin proxy config, cross-site cookie fix
- `f208dd9` — Idempotent, advisory-locked production DB migration & official dataset bootstrap (`120 / 3,000`)
- `874b379` — Fixed P0 MCP `cartViewSchema` (`budgetCeilingPaise` + `.passthrough()`) and upgraded eval harness to v3
- `ae1fe7b` — Enforced always-same-origin relative `/api/*` URLs in browser client
- `7df4dd6` — Operation Sovereign: `compiler.ts`, `planner.ts`, completion verifier, postfix allergen fix, SSE `.join("")`
- `4e36599` — Emit fallback text delta, curly-apostrophe refusal fix
- `344462a` — Consecutive-failure circuit breaker, Hindi/structured refusal evaluation, preserved `final-proof-40.jsonl`
- `699b510` — Fixed Gemini multi-step tool calling by preserving and replaying `extra_content.google.thought_signature`

## 5. Known Limitations (Honest Disclosure)
- Free-tier Render services sleep after idle periods (~20–35 s cold start).
- `intent-20` produced an empty assistant response after 9 tool calls under tight `tree_nut` + `₹150` dessert constraints.
- Local Docker Desktop was stopped during this session; full live DB verification was performed directly against production Render PostgreSQL.
- No OAuth flow implemented on `/mcp` (competition bearer-token contract only).
