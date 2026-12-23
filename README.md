# Twiggy Genie

Order food using natural language — via a Twiggy Commerce API, a remote MCP server, and a conversational
web app — with dietary, allergen, budget and confirmation safety enforced by deterministic backend code,
never by an LLM's goodwill. Built for India AI Open 2026 (AI Engineer — Build track).

**Project Olympus (this state).** Production-hardening release: idempotent DB bootstrap + four-state
health contract, ORACLE evaluator validation of the corrected (v2) scoring methodology, the MCP
output-schema fix with listTools-first verification of all 8 tools, **Constraint Proof** (backend-derived
trivalent verification on every cart/preview, request-only tightenings enforced server-side), **ATLAS**
(transparent weighted ranking + safe trade-off explorer that never relaxes a constraint), the
**ask-vs-act decision table** with regression suite, a 32-case adversarial catalog with an explicit
deterministic/live split, and full documentation honesty (the historical "39/40 = 97.5%" claim is
superseded by **10 PASS · 19 FAIL · 11 NEEDS_RERUN · 0 orders**). Feature-by-feature status:
[`docs/RELEASE-REPORT.md`](docs/RELEASE-REPORT.md). Live-LLM runs remain BLOCKED (no provider key);
production deployment is REQUIRES HUMAN ACTION ([`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)).

**Phase 06: Ascension.** Adds Hinglish constraint/consent parsing, live pushed order
tracking (SSE), preference memory ("order my usual", inspectable and disableable), voice input in the
Genie UI, a production deployment blueprint (`render.yaml`, Dockerfiles, `docs/DEPLOYMENT.md`), and a
corrected evaluation methodology (v2, positive-evidence scoring) that honestly re-scores the Phase 05
evidence. **Public deployment is blocked in this environment** (no hosting credentials); everything else
is verified locally. See the Phase 06 report.

**Phase 04: Genie.** Everything from Phase 03 plus Genie, the conversational agent at
**`/genie`**: streamed chat (SSE) over a persistent conversation state machine, an LLM tool-calling loop
that drives the **same `/mcp` tools** through `TwiggyMcpClient` (the model cannot call `place_order`),
deterministic ask-vs-act guards, a backend consent controller (encrypted pending confirmations, two-stage
>₹2,000 flow), persistent tighten-only request budgets (now also enforced as a cart ceiling in commerce),
recommendation cards + live cart in a three-column UI, and httpOnly-cookie browser sessions (bearer/eval/MCP
flows unchanged). Provider is swappable by env (`LLM_PROVIDER/MODEL/API_KEY`). **Live-LLM evaluation is
currently blocked — no provider key in this environment** (`evals/genie-results.json`); controller logic is
verified by 17 deterministic mock-model tests over real MCP. Docs: [`docs/GENIE.md`](docs/GENIE.md), [`docs/MCP.md`](docs/MCP.md).

Exact contracts preserved for the competition:
MCP tools (future): `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`,
`place_order`, `track_order`, `cancel_order` at `/mcp` · Eval endpoint (live now): `POST /api/eval/token`.

## Prerequisites

- Node.js ≥ 20 and pnpm 10 (`corepack enable` or `npm i -g pnpm`)
- Docker + Docker Compose (for local PostgreSQL — already used by another project on 5432? Twiggy uses **5433**)
- Git

## Quick start

```bash
pnpm install
cp .env.example .env        # adjust DATABASE_URL if needed; defaults match docker-compose
pnpm db:up                  # starts PostgreSQL on localhost:5433 (db: twiggy)
# create the test database once:
docker compose exec db createdb -U twiggy twiggy_test
pnpm db:migrate             # applies Drizzle migrations
pnpm db:ingest              # imports the official dataset (see below)
pnpm dev                    # API on :4000, web on :3000 (builds workspace packages first)
```

Create `.env` from `.env.example` (placeholders only — never commit `.env`). `.env.example` is the field reference.

## Dataset

Download the official dataset and extract it to `data/raw/extracted/twiggy_genie_v1/`:

```
https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip
```

Dataset files are **not committed** (the dataset README states no redistribution permission).
`pnpm db:ingest` reads `restaurants.json` + `dishes.json` from `$DATA_DIR`
(default `data/raw/extracted/twiggy_genie_v1`), upserts by original ids (`R001…`, `D0001…`),
and writes a structured report to `data/ingestion-report.json`.
Verified Phase 01 run: 120/120 restaurants, 3,000/3,000 dishes, 0 duplicates/invalid/orphans;
875 dishes have no listed allergens. Details and discrepancies: [`docs/DATASET.md`](docs/DATASET.md).

## Commands

| Command | What it does |
|---|---|
| `pnpm db:up` | Start local PostgreSQL (Docker Compose, port 5433) |
| `pnpm db:migrate` | Apply migrations (`DATABASE_URL`) |
| `pnpm db:ingest` | Ingest official dataset (idempotent) |
| `pnpm dev` | Build packages, then API + web in parallel |
| `pnpm test` | Builds packages, then runs Vitest against a **real** test DB (`DATABASE_URL_TEST`, default `…/twiggy_test`) |
| `pnpm lint` | ESLint (max-warnings 0) |
| `pnpm typecheck` | TypeScript across all packages/apps |
| `pnpm build` | Build packages + API + web |

For tests, copy `.env.example` to `.env` or set `DATABASE_URL_TEST` explicitly (CI creates `twiggy_test` as a service DB).

## API (Phase 01 surface)

Base URL: `http://127.0.0.1:4000`. Auth: `Authorization: Bearer <token>` (Argon2id passwords, SHA-256-hashed
token storage, 7-day expiry, revocable). Identity is always derived from the verified token — never from body/query.

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /api/health` | — | `{status, db}` verified against PostgreSQL |
| `POST /api/auth/register` | — | Register (email, password ≥8, optional profile fields) → `{token, user}` |
| `POST /api/auth/login` | — | Login → `{token, user}` |
| `POST /api/auth/logout` | bearer | Revoke current token |
| `GET /api/auth/me` | bearer | Current user + profile |
| `GET /api/profile` | bearer | Own profile (diet, city, budget, allergens) |
| `PATCH`/`PUT /api/profile` | bearer | Update own profile (strict schema; unknown fields rejected) |
| `GET /api/addresses` | bearer | Own addresses |
| `GET /api/restaurants` | bearer | Search: `city, cuisine, q, diet, allergens, min/maxPriceRupees, minRating, spiceMax, maxEtaMinutes, includeUnavailable, sort, page, limit` — profile diet/allergens auto-applied, stricter-only overrides |
| `GET /api/restaurants/:id/menu` | bearer | Menu with per-dish compatibility flags (no catalogue free text forwarded) |
| `GET /api/cart` | bearer | Active cart + pricing breakdown + ETA |
| `POST /api/cart/items` | bearer | Add item `{dishId, quantity}` (201; coded 4xx on safety/budget/conflict) |
| `PATCH /api/cart/items/:dishId` | bearer | Set quantity (0 removes); re-runs safety gate |
| `DELETE /api/cart/items/:dishId` · `DELETE /api/cart` | bearer | Remove item / clear cart |
| `POST /api/cart/preview` | bearer | `{budget?}` → confirmation token (5 min, single-use); `requiresHighValueConfirmation` if total > ₹2,000 |
| `POST /api/cart/preview/high-value-confirmation` | bearer | Extra acknowledgment for >₹2,000 previews |
| `POST /api/orders` | bearer | `{confirmationToken}` → atomic placement (201 tracked order) |
| `GET /api/orders` · `GET /api/orders/:id` | bearer | Own order history / tracking (simulator status + history) |
| `POST /api/orders/:id/cancel` | bearer | Cancel while PLACED/ACCEPTED only |

Commerce error codes are stable and machine-readable (`DIET_RESTRICTION`, `ALLERGEN_RESTRICTION`,
`UNKNOWN_ALLERGEN_METADATA`, `RESTAURANT_CLOSED`, `BUDGET_EXCEEDED`, `CART_CONFLICT`, `EMPTY_CART`,
`INVALID_CONFIRMATION`, `CONFIRMATION_STALE`, `CONFIRMATION_EXPIRED`, `CONFIRMATION_CONSUMED`,
`HIGH_VALUE_CONFIRMATION_REQUIRED`, `INVALID_STATE`, …). One restaurant per cart (explicit `CART_CONFLICT`,
never silent replacement). No delivery fee/tax is charged in this simulation — breakdown fields are explicit zeros.
| `POST /api/addresses` | bearer | Add address (`isDefault` unsets others, transactionally) |
| `DELETE /api/addresses/:id` | bearer | Delete own address (404 if not owned) |
| `POST /api/eval/token` | — | **Competition contract** (below) |

### Evaluation token (exact contract)

```bash
curl -X POST http://127.0.0.1:4000/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Pune","budget":500}'
# → 201 {"token":"…"}
```

Rules: `diet` ∈ `veg|jain|eggetarian|nonveg`; `budget` is a positive whole-rupee integer (stored as paise);
`allergens` are normalised (`peanuts`→`peanut`, `Tree Nuts`→`tree_nut`); unknown/invalid values → 400.
Every call creates a **fresh** evaluation user with that profile and returns its bearer token — no login or
LLM key needed. The token authenticates against the API now and the future `/mcp` endpoint. Demo:

```bash
TOKEN=$(curl -s -X POST http://127.0.0.1:4000/api/eval/token -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Pune","budget":500}' | node -e "process.stdin.on('data',d=>console.log(JSON.parse(d).token))")
curl -s http://127.0.0.1:4000/api/auth/me -H "Authorization: Bearer $TOKEN"
```

### Commerce walkthrough (real services, no chat)
1. Log in (or mint an eval token below), open **Restaurants** — closed places are hidden unless you tick
   “Show closed”, and unsafe dishes for your profile are flagged with the reason.
2. Add dishes, open **Cart**, adjust quantities, **Preview order**, then **Place order**.
   Orders over ₹2,000 require clicking the extra high-value confirmation first.
3. **Orders → track**: the simulated status advances PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY →
   DELIVERED over ~2 minutes (configurable). Cancel is available only before PREPARING.

Browser e2e (Playwright, real Chromium): start API + web (`pnpm build`, API on :4000, `next start` on :3000), then `pnpm test:e2e`.

## MCP endpoint

```
POST /mcp   Streamable HTTP (stateless JSON) · Authorization: Bearer <token> (eval tokens work as-is)
SDK: @modelcontextprotocol/sdk 1.32.3 · protocol negotiated up to 2025-11-25 · server "twiggy-genie" 0.2.0
```

```bash
# MCP Inspector (tested client, v2.13.0):
TOKEN=$(curl -s -X POST http://127.0.0.1:4000/api/eval/token -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Pune","budget":500}' | jq -r .token)
npx @modelcontextprotocol/inspector --cli http://127.0.0.1:4000/mcp --transport http \
  --method tools/list --header "Authorization: Bearer $TOKEN"
npx @modelcontextprotocol/inspector --cli http://127.0.0.1:4000/mcp --transport http \
  --method tools/call --tool-name search_restaurants --tool-arg city=Pune --tool-arg max_price=300 \
  --header "Authorization: Bearer $TOKEN"
pnpm test:mcp   # real-HTTP SDK integration + adversarial + 18 hidden-test-simulation scenarios
```

Tool inventory, schemas, confirmation/high-value flows: [`docs/MCP.md`](docs/MCP.md); sanitized Inspector evidence: [`docs/MCP-EVIDENCE.md`](docs/MCP-EVIDENCE.md).
Notes: no OAuth is implemented or claimed (competition bearer contract); GET /mcp without SSE Accept → 406;
Claude Desktop/Cursor were not tested in this environment.

### Genie endpoints (authenticated; browser cookie or bearer)
`POST /api/conversations` · `GET /api/conversations` · `GET /api/conversations/:id` (detail + live cart) ·
`POST /api/conversations/:id/messages` (SSE stream) · `POST /api/conversations/:id/confirm` (SSE; deterministic placement).
Set `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY` (or provider key) and `GENIE_ENCRYPTION_KEY` to enable live chat — without a key Genie truthfully reports `LLM_NOT_CONFIGURED`.

## Measured evaluation summary

### Corrected (v2 methodology) — the numbers that count

**10 PASS · 19 FAIL · 11 NEEDS_RERUN · 0 orders placed** — re-scored from the
recorded Phase 05 evidence under the corrected methodology (positive evidence
required per case class), `evals/baseline-v2-rescored.json`. A fresh v2 live
run is required for a trustworthy headline and is **BLOCKED** until a provider
key is supplied; no live success is claimed for this release.

### Deterministic suites (this release — measured)

```
pnpm test:        229/229 tests · 15 files (includes ORACLE evaluator suite,
                  ask-vs-act table, Constraint Proof, ATLAS explorer,
                  adversarial catalog integrity)
pnpm lint:        0 errors
pnpm typecheck:   0 errors
apps/api build:   OK     apps/web typecheck + build: OK
MCP evidence:     all 8 tools verified listTools-first against a prod build
                  with validation active (docs/MCP-EVIDENCE.md)
```

### Historical v1 run (2026-12-21) — superseded, do not cite as success

The original live run (Groq `openai/gpt-oss-20b`) reported "39/40" under a
scoring methodology the Phase 06 audit proved **vacuous**: negative-only
expectations passed when the agent did nothing (**0 orders placed**, many cases
with 0 tool calls). That headline is invalid and must never be repeated as
task success. Raw v1 artefacts are preserved for transparency
(`evals/baseline-results.json`) with the correction recorded in
`evals/baseline-v2-rescored.json`. Incidental v1 telemetry (not success
claims): P50 latency 26.7 s · P95 108.6 s · 141,274 tokens · cost unavailable
(free tier) · adversarial cases not run live (quota).

Harness: `pnpm eval:genie [--limit N --case 1,2 --concurrency N --resume --output file]` and
`pnpm eval:genie:adversarial`. Reports: `evals/baseline-report.md`, `evals/final-report.md`,
`evals/failure-analysis.md`. Baseline is preserved and never overwritten with improved numbers.
Walkthrough prep: [`docs/WALKTHROUGH.md`](docs/WALKTHROUGH.md).

## Demo account

Register any email at `/register` (web, :3000) or via `POST /api/auth/register`, e.g.
`demo@example.com` / any 8+ character password you choose locally. There is no seeded/shared demo credential.

## Repository layout

```
apps/web        Next.js app (register/login/profile shell)
apps/api        Fastify API (auth, profile, addresses, eval token, health)
packages/contracts  Zod schemas, diet enum, allergen normalisation
packages/domain     Deterministic safety rules (diet/allergen/budget/ownership/availability)
packages/database   Drizzle schema, migrations, ingestion engine, client
packages/config     Env validation
scripts/ingest  Dataset ingestion CLI        tests/ + apps/api/tests  real-DB tests
docs/DATASET.md     Dataset findings
```

## Security notes (summary — see ARCHITECTURE.md)

Argon2id hashing; bearer tokens hashed at rest, expiring, revocable; per-user ownership enforced in every
query; strict Zod schemas (mass-assignment rejected); rate limiting; catalogue descriptions treated as
untrusted data (8 restaurants contain prompt injections — see `docs/DATASET.md`).

## AI usage disclosure

Phase 01 was implemented with AI coding assistance (Muse, via OpenCode) under human direction,
with all tests/builds actually executed locally. See [`AI_USAGE.md`](AI_USAGE.md) for an honest per-task record,
limitations, and what still requires human verification. No human reviews are fabricated there.

## Known limitations

- No LLM agent yet (Phase 04); MCP clients requiring OAuth authorization flows are not supported (bearer-token contract only, as specified).
- Dataset files are not redistributed; judges must download the official zip to re-run ingestion.
- `pnpm build` (packages → API → Next.js) passed repeatedly in Phase 02 (~30s); CI still runs the steps separately for clarity.
- Web tokens are kept in `localStorage` for this hackathon-phase shell (acceptable for bearer-token demo, revisit before production).
- CORS is restricted to `CORS_ORIGINS` (default: local web origins); set it for your deployment origin.
