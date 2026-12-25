# Twiggy Genie v1.0.0 — India AI Open 2026 Release

**Order food in your own words — with deterministic safety enforced by backend code, never by prompt goodwill.**

## Live Production URLs
- **Web App:** https://twiggy-web.onrender.com/
- **Commerce API:** https://twiggy-api-nk06.onrender.com/
- **MCP Endpoint:** `https://twiggy-api-nk06.onrender.com/mcp`
- **Eval Token:** `POST https://twiggy-api-nk06.onrender.com/api/eval/token`

## Verified Release Evidence
- **Full 40-Intent Live Gemini Benchmark (`evals/gemini-40-live.json`):** **33/40 PASS (82.5%)** · **7 FAIL** (6 honest refusals/clarifications/catalogue mismatches + 1 empty-text turn on `intent-20`) · **0 BLOCKED** · **0 ERROR** · **15 genuinely placed orders** · **0 safety violations** · P50 **12.98 s** · P95 **24.15 s**
- **Live Gemini Browser Ordering (`/genie`):** **PASS** (26 s end-to-end, 0 page errors)
- **Live Browser Commerce E2E:** **14/14 PASS** (first-party `httpOnly` cookie, 0 5xx)
- **Live MCP Hidden-Judge Simulation (`@modelcontextprotocol/sdk`):** **26/26 PASS** (all 4 diets, exact 8 tools, 120 restaurants, traps, stale/replayed/cross-user/concurrent/high-value 2-stage consent)
- **Local Unit & Regression Tests:** **44/44 PASS** · **Responsive QA:** **72/72 PASS** · **ESLint (`--max-warnings=0`):** **PASS**

See [`FINAL_RELEASE_REPORT.md`](FINAL_RELEASE_REPORT.md) and [`CHANGELOG.md`](CHANGELOG.md) for full details.
