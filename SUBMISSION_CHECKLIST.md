# India AI Open 2026 — Submission Checklist

- [x] **Public GitHub repository:** `https://github.com/Rishto07/twiggy-genie` (branch `main`, clean history, 0 real secrets)
- [x] **Live Frontend URL:** `https://twiggy-web.onrender.com/` (14/14 live Playwright E2E checks passed)
- [x] **Live API URL:** `https://twiggy-api-nk06.onrender.com/` (`GET /api/health` → `200 ok`)
- [x] **Production DB initialized:** Idempotent startup bootstrap (`f208dd9`) applied migrations & ingested 120 restaurants / 3,000 dishes
- [x] **First-party browser auth:** Same-origin Next.js `/api/*` rewrite proxy active (`localStorage.length === 0`, `httpOnly` cookie)
- [x] **Mandatory eval-token contract:** `POST /api/eval/token` → `201 {"token":"..."}` verified live
- [x] **Mandatory MCP contract:** `POST /mcp` returns exact 8 tools; **26/26** live `@modelcontextprotocol/sdk` hidden-judge checks passed
- [x] **Live Genie LLM streaming:** Confirmed HTTP 200 SSE stream on Render
- [x] **Honest evaluation methodology:** Upgraded to v3 (`scripts/eval/harness.ts`) with 7 regression tests; live sample recorded in `evals/apex-v3-live.json` (**5/10 PASS, 0 safety violations**)
- [x] **Submission docs complete:** `README.md`, `FINAL_RELEASE_REPORT.md`, `JUDGE_DEMO_GUIDE.md`, `WALKTHROUGH_PREPARATION.md`, `SUBMISSION_CHECKLIST.md`
- [ ] **Optional before deadline (27 Dec 2026):** Run all 40 official intents under Methodology v3 using a stronger tool-calling model (`gemini-2.5-flash` / `gpt-4o-mini`) to raise task completion above 95%
- [ ] **Optional before deadline:** Start local Docker Desktop to run full local Postgres-backed `pnpm test`, `pnpm test:mcp`, and `pnpm test:e2e`
