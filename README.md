# Twiggy Genie

Order food using natural language — via a Twiggy Commerce API, a remote MCP server, and a conversational
web app — with dietary, allergen, budget and confirmation safety enforced by deterministic backend code,
never by an LLM's goodwill. Built for India AI Open 2026 (AI Engineer — Build track).

**Phase 02 (this state): commerce.** Everything from Phase 01 (monorepo, PostgreSQL, ingestion, auth,
evaluation-token contract) plus a complete deterministic commerce engine: restaurant search/menu with
profile-aware safety filtering, persistent carts, order preview with backend-held confirmations, atomic
single-use order placement, a >₹2,000 two-stage confirmation, a simulated order lifecycle
(PLACED→ACCEPTED→PREPARING→OUT_FOR_DELIVERY→DELIVERED, CANCELLED), and a working commerce web UI.
The `/mcp` server exposes these same services in Phase 03 (see `ARCHITECTURE.md`); there is no LLM yet.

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

- No MCP server or LLM agent yet (Phase 03) — commerce services are exposed over REST only, designed to be reused as-is by MCP tools.
- Dataset files are not redistributed; judges must download the official zip to re-run ingestion.
- `pnpm build` (packages → API → Next.js) passed repeatedly in Phase 02 (~30s); CI still runs the steps separately for clarity.
- Web tokens are kept in `localStorage` for this hackathon-phase shell (acceptable for bearer-token demo, revisit before production).
- CORS is restricted to `CORS_ORIGINS` (default: local web origins); set it for your deployment origin.
