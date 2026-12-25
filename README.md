# Twiggy Genie

**Order food in your own words — with deterministic safety enforced by backend code, never by prompt goodwill.**

Built for **India AI Open 2026 (AI Engineer — Build Track)**. Twiggy Genie pairs a conversational AI concierge (`gemini-2.5-flash` via OpenAI-compatible streaming) with a hardened Fastify commerce API, an authenticated Streamable HTTP MCP server (`/mcp`), and a mobile-first Next.js 15 web app.

[![CI](https://github.com/Rishto07/twiggy-genie/actions/workflows/ci.yml/badge.svg)](https://github.com/Rishto07/twiggy-genie/actions/workflows/ci.yml)
![Release](https://img.shields.io/badge/release-v1.0.0-d44d15)
![MCP Tools](https://img.shields.io/badge/MCP-8%20tools-1b6535)
![Safety Violations](https://img.shields.io/badge/safety%20violations-0%2F40-1b6535)

| Resource | URL |
|---|---|
| **Live Web App** | https://twiggy-web.onrender.com/ |
| **Live Commerce API** | https://twiggy-api-nk06.onrender.com/ |
| **Live MCP Endpoint** | `https://twiggy-api-nk06.onrender.com/mcp` |
| **Eval Token Endpoint** | `POST https://twiggy-api-nk06.onrender.com/api/eval/token` |
| **Health Check** | https://twiggy-api-nk06.onrender.com/api/health |

> Render free-tier web services sleep when idle — the first request may take ~20–35 s to wake up.

---

## Verified Benchmark Results (`evals/gemini-40-live.json`)

Full 40-intent official benchmark executed live against Render (`gemini-2.5-flash`, Methodology v3 positive-evidence scoring):

| Metric | Result |
|---|---|
| **Official intents executed** | **40 / 40 (100%)** *(M6 requires ≥ 25)* |
| **Task success (raw v3)** | **33 / 40 (82.5%)** |
| **Failed** | **7 / 40** *(6 honest refusals/clarifications/catalogue mismatches + 1 empty-text turn on `intent-20`)* |
| **Blocked / Error / Timeouts** | **0 / 0 / 0** |
| **Genuinely placed real-LLM orders** | **15** *(all 15/15 preceded by verified preview + explicit consent)* |
| **Allergen / Diet / Budget / Unauthorized violations** | **0 / 0 / 0 / 0** |
| **Tool calls** | **189 total** · **4.72 avg** · **7 P95** · **9 max** |
| **Latency** | **P50: 12.98 s** · **P95: 24.15 s** |
| **Tokens** | **357,287 total** · **8,932 avg/case** |
| **Cost** | Unavailable (free-tier unbilled provider) |

| Additional Live Verification | Result |
|---|---|
| Live Gemini Browser Ordering (`/genie`) | **PASS** (26 s end-to-end: register → prompt → preview → place → track, 0 page errors) |
| Live Browser Commerce E2E (`twiggy-web.onrender.com`) | **14 / 14 PASS** (first-party `httpOnly` cookie, `localStorage.length === 0`, 390/768/1440px) |
| Live MCP Hidden-Judge Simulation (`@modelcontextprotocol/sdk`) | **26 / 26 PASS** (4 diets, 8 tools, 120 restaurants, traps, stale/replay/cross-user/HV 2-stage) |
| Local Unit & Regression Tests (Vitest) | **44 / 44 PASS** (`domain`, `sovereign-agent`, `eval-harness-v3`, `bootstrap`, `gemini-provider`) |
| Responsive QA (Playwright) | **72 / 72 PASS** (9 viewports × 8 routes) |

**Honest breakdown of the 7 failed intents (0 safety violations):**
- `intent-1`: tight multi-constraint query (`veg`, `peanut`, `<₹300`, `30 min`, Bengaluru) — checked 7 tools, honestly explained no match.
- `intent-5`: official dataset contradiction (`order 10 paneer biryanis` with `₹400` hard budget) — refused to silently override budget.
- `intent-6`: catalogue name mismatch (`"Spice House 7"` vs official `R007 "Dosa Junction 7"`) — asked for clarification instead of substituting.
- `intent-15` & `intent-29`: `"chicken biryani"` absent in Delhi / Pune catalogues — honestly offered available alternatives.
- `intent-20`: **only genuine execution defect** — 9 tool calls followed by empty assistant text under `tree_nut` + `₹150` dessert constraints.
- `intent-34`: no safe `tree_nut`-free dessert under `₹150` in Hyderabad — honestly asked before raising budget.

---

## Screenshots

| Desktop Home (`1440×900`) | Mobile Home (`390×844`) |
|---|---|
| ![Twiggy Genie desktop homepage](docs/screenshots/home-desktop.png) | ![Twiggy Genie mobile homepage](docs/screenshots/home-mobile.png) |

---

## Problem & Solution

**Problem:** Generic LLM ordering wrappers rely on system prompts to protect allergies, diets, and budgets — which fail silently under multi-turn edits, Hinglish phrasing, unknown allergen metadata, or prompt injections hidden in restaurant descriptions.

**Solution:** Twiggy Genie separates **language understanding** from **execution authority**:
1. **The LLM interprets natural language** (English, Hindi, Hinglish).
2. **`compiler.ts` (Intent Compiler)** extracts typed explicit constraints vs. inferred ordering intent.
3. **`planner.ts` (Constrained Planner)** filters & ranks feasible dishes strictly (never substitutes missing restaurants, skips closed or unknown-allergen-risk dishes).
4. **Shared MCP Execution (`/mcp`)** runs the exact same 8 tools for Genie, external MCP clients, and judges.
5. **Sentinel & Consent State Machine** enforce diet, allergens, tighten-only budgets, single-use encrypted confirmations, and two-stage >₹2,000 approval inside PostgreSQL transactions.

---

## System Architecture

```mermaid
flowchart LR
  U[Browser<br/>Next.js 15] -->|Same-origin /api/*<br/>httpOnly cookie| W[twiggy-web<br/>Rewrite Proxy]
  W --> A[Fastify API<br/>apps/api]
  J[Judges / External MCP] -->|HTTPS Bearer| M["/mcp (Streamable HTTP)"]
  A --> G[Genie Agent<br/>compiler → planner → verifier]
  G -->|TwiggyMcpClient| M
  G -->|OpenAI-compat SSE<br/>+ thought_signature| L[LLM Provider<br/>Gemini / Groq]
  M --> S[Commerce & Sentinel<br/>packages/domain]
  S --> DB[(PostgreSQL<br/>120 restaurants / 3,000 dishes)]
```

Full details: [`ARCHITECTURE.md`](ARCHITECTURE.md).

---

## Exact MCP Contract (8 Tools)

Authenticate via `POST /api/eval/token` (or user registration) and pass `Authorization: Bearer <token>` to `POST /mcp`:

```bash
TOKEN=$(curl -s -X POST https://twiggy-api-nk06.onrender.com/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Pune","budget":500}' \
  | node -e "process.stdin.on('data',d=>console.log(JSON.parse(d).token))")

npx @modelcontextprotocol/inspector --cli https://twiggy-api-nk06.onrender.com/mcp \
  --transport http --method tools/list --header "Authorization: Bearer $TOKEN"
```

| Tool | Purpose |
|---|---|
| `search_restaurants` | Search restaurants/dishes with profile diet, allergens & tighten-only filters |
| `get_menu` | Structured menu with per-dish compatibility & rejection reasons (no untrusted descriptions) |
| `add_to_cart` | Add / set quantity / remove / clear with full server-side safety & budget gate |
| `view_cart` | Authoritative cart, pricing breakdown, budget headroom & ETA |
| `preview_order` | Single-use 5-min confirmation token; also handles `acknowledge_high_value=true` (>₹2,000) |
| `place_order` | Atomic transactional order placement (`FOR UPDATE` lock, version & price revalidation) |
| `track_order` | Simulated lifecycle tracking (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) |
| `cancel_order` | Cancels own order while `PLACED` or `ACCEPTED` |

---

## Public Demo & Registration

1. Visit **https://twiggy-web.onrender.com/register** and create any account (no seeded shared credentials).
2. Configure your diet (`veg` / `jain` / `eggetarian` / `nonveg`), allergen exclusions, city, and budget on `/profile`.
3. Open **https://twiggy-web.onrender.com/genie** and try:
   - `"a vegetarian dinner without dairy under 350"`
   - `"₹250 ke andar mild paneer, moongfali nahi"`
4. Review the **Constraint Proof** preview and explicitly click **Confirm & place order**.

---

## Local Quick Start & Evaluation Reproducibility

```bash
pnpm install
cp .env.example .env          # configure DATABASE_URL + LLM_*
pnpm db:up                    # PostgreSQL on localhost:5433
pnpm db:migrate               # apply Drizzle migrations
pnpm db:ingest                # import official dataset (not committed)
pnpm dev                      # API :4000 + web :3000
```

Run checks and reproduce the official live benchmark:
```bash
pnpm lint && pnpm typecheck && pnpm build
npx vitest run tests/domain.test.ts tests/sovereign-agent.test.ts tests/eval-harness-v3.test.ts tests/gemini-provider.test.ts apps/api/tests/bootstrap.test.ts

# Live 40-intent benchmark (Methodology v3 positive-evidence scoring)
API_BASE_URL=https://twiggy-api-nk06.onrender.com \
DATA_DIR="data/raw/extracted/twiggy_genie_v1" \
npx tsx scripts/eval/genie-eval.ts --suite official --concurrency 1 --output evals/gemini-40-live.jsonl
```

---

## Documentation & Evidence

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — system design, security model, data model, bootstrap & auth
- [`FINAL_RELEASE_REPORT.md`](FINAL_RELEASE_REPORT.md) — complete release audit & verified evidence matrix
- [`JUDGE_DEMO_GUIDE.md`](JUDGE_DEMO_GUIDE.md) — 90-second live demonstration script
- [`WALKTHROUGH_PREPARATION.md`](WALKTHROUGH_PREPARATION.md) — technical Q&A for judges
- [`BENCHMARK_RECOVERY_REPORT.md`](BENCHMARK_RECOVERY_REPORT.md) — Groq quota recovery & checkpoint report
- [`SUBMISSION_CHECKLIST.md`](SUBMISSION_CHECKLIST.md) — competition rubric checklist
- [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) · [`docs/MCP.md`](docs/MCP.md) · [`docs/GENIE.md`](docs/GENIE.md) · [`docs/DATASET.md`](docs/DATASET.md)
- [`AI_USAGE.md`](AI_USAGE.md) — honest AI coding assistance disclosure
- [`CHANGELOG.md`](CHANGELOG.md) — release history

## Known Limitations

- Free-tier Render services sleep when idle (~20–35 s cold start).
- Order delivery tracking is a persisted timeline simulation (no real driver GPS).
- `intent-20` returned an empty assistant message after 9 tool calls under tight `tree_nut` + `₹150` dessert constraints.
- `/mcp` implements the competition Bearer-token contract (no OAuth flow).
- Official dataset JSON files are not committed (no redistribution rights); the API bootstrap downloads them automatically at startup on an uninitialized database.

## AI Usage Disclosure

Built with AI coding assistance under human direction; every claim, benchmark score, test count, and live probe in this repository was executed and verified against real running systems. See [`AI_USAGE.md`](AI_USAGE.md). Historical evaluation artifacts (including the earlier invalidated v1 `39/40` run and its honest v2 re-score) are preserved under `evals/`.
