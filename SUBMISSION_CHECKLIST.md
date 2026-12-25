# India AI Open 2026 — Submission Checklist

- [x] **Public GitHub repository:** `https://github.com/Rishto07/twiggy-genie` (branch `main`, clean history, 0 real secrets)
- [x] **Live Frontend URL:** `https://twiggy-web.onrender.com/` (14/14 live commerce E2E + live Gemini ordering in 26 s)
- [x] **Live API URL:** `https://twiggy-api-nk06.onrender.com/` (`GET /api/health` → `200 ok`)
- [x] **Production DB initialized:** Idempotent advisory-locked startup bootstrap (`f208dd9`) applied migrations & ingested 120 restaurants / 3,000 dishes
- [x] **First-party browser auth:** Same-origin Next.js `/api/*` rewrite proxy active (`localStorage.length === 0`, `httpOnly` cookie)
- [x] **Mandatory eval-token contract:** `POST /api/eval/token` → `201 {"token":"..."}` verified live
- [x] **Mandatory MCP contract:** `POST /mcp` returns exact 8 tools; **26/26** live `@modelcontextprotocol/sdk` hidden-judge checks passed
- [x] **Live Gemini multi-step tool calling:** Fixed `extra_content.google.thought_signature` preservation & replay (`699b510`)
- [x] **Full 40-intent live benchmark (M6 ≥25):** `evals/gemini-40-live.json` — **40/40 executed · 33/40 PASS (82.5%) · 7 FAIL · 0 BLOCKED · 0 ERROR · 15 genuinely placed orders · 0 safety violations**
- [x] **Unit & regression tests:** **44/44 PASS** (`domain` 21, `sovereign-agent` 8, `eval-harness-v3` 7, `bootstrap` 4, `gemini-provider` 4)
- [x] **Submission docs complete:** `README.md`, `FINAL_RELEASE_REPORT.md`, `JUDGE_DEMO_GUIDE.md`, `WALKTHROUGH_PREPARATION.md`, `BENCHMARK_RECOVERY_REPORT.md`, `SUBMISSION_CHECKLIST.md`
