# Twiggy Genie — Architecture

## Overview

TypeScript-first pnpm-workspace monorepo. A Next.js web app talks to one Fastify API over HTTP with
bearer tokens; PostgreSQL (via Drizzle) is the system of record. Future phases add an MCP server at
`/mcp` and an LLM agent **on top of the same API/domain layer** — the agent proposes, deterministic
backend code disposes.

```mermaid
flowchart LR
  WEB[Next.js web app<br/>apps/web] -->|HTTPS + Bearer| API[Fastify API<br/>apps/api]
  JUDGE[Automated judges / evals] -->|POST /api/eval/token| API
  MCP[Phase 02: MCP server /mcp] -.-> API
  LLM[Phase 02+: LLM agent] -.-> API
  API --> DOM[packages/domain<br/>deterministic safety]
  API --> DB[(PostgreSQL<br/>packages/database)]
  ING[scripts/ingest] --> DB
  ING -.->|official JSON dataset<br/>untrusted text| DS[(dataset files<br/>not committed)]
```

## Data model

```mermaid
erDiagram
  users ||--|| profiles : has
  users ||--o{ user_allergens : has
  users ||--o{ addresses : owns
  users ||--o{ auth_tokens : holds
  users ||--o{ carts : owns
  users ||--o{ orders : places
  users ||--o{ order_confirmations : requests
  users ||--o{ conversations : has
  restaurants ||--o{ dishes : serves
  dishes ||--o{ dish_allergens : lists
  carts ||--o{ cart_items : contains
  carts ||--|| order_confirmations : confirmed_as
  restaurants ||--o{ carts : fulfilled_by
  restaurants ||--o{ orders : fulfilled_by
  orders ||--o{ order_items : contains
  orders ||--o{ order_status_events : tracks
  conversations ||--o{ conversation_messages : contains
```

Key points: users/profiles split (auth identity vs food profile); `restaurants.source_id`/`dishes.source_id`
are the **original dataset ids** (`R001`, `D0001`) kept verbatim as primary keys; money is integer paise
everywhere; order items snapshot name+price; `carts.version` increments on mutation; confirmations store
`cart_version`, expiry and single-use `consumed_at`. Full DDL: `packages/database/migrations/`.

## Module responsibilities

| Package | Responsibility | Must never |
|---|---|---|
| `packages/contracts` | Zod request schemas, diet enum (`veg|jain|eggetarian|nonveg`), allergen normalisation/aliases | trust client identity fields |
| `packages/domain` | Pure deterministic rules: diet compatibility, allergen safety (unknown ⇒ unsafe), budget/quantity/currency, ownership, restaurant availability (incl. overnight hours) | depend on LLM output, DB, or HTTP |
| `packages/database` | Drizzle schema/migrations, client, idempotent ingestion engine + report | fabricate allergen guarantees |
| `packages/config` | Env validation at boot | default secrets in code |
| `apps/api` | Fastify HTTP surface: auth, profile, addresses, eval token, health; auth middleware; rate limits | accept `userId` from body/query |
| `apps/web` | Next.js shell: register/login/profile/addresses; calls API with stored bearer token | show fake data/features |

## Authentication design

- Passwords: Argon2id (`memoryCost 19456, timeCost 2`). Login errors are uniform ("Invalid email or password").
- Tokens: 32 random bytes (base64url), returned once; DB stores only SHA-256 hash + scope (`session`/`eval`),
  7-day expiry, `revoked_at` for logout. Verification is one indexed lookup by hash.
- Identity: resolved solely from the verified token in `Authorization` header. Handlers receive `req.userId`
  from middleware; strict schemas reject extra fields (e.g. `role`, `isEvalUser`, `userId`) — mass-assignment tested.
- Rate limits: global 600/min/IP; auth endpoints 30/min; eval token 300/min (abuse protection without blocking judges).
- Errors never echo passwords/tokens; password/token values are never logged.

## Data ownership model

Every private row (`profiles`, `addresses`, `carts`, `orders`, confirmations, conversations) carries `user_id`
FK. Queries always scope `WHERE user_id = <token user>`; cross-user probes return 404, not 403-leaks
(tested for addresses). `canAccessOwnedResource` in domain is the reusable guard for Phase 02 services.

## Planned MCP flow (Phase 02, designed-for now)

`/mcp` will expose exactly: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`,
`place_order`, `track_order`, `cancel_order` — authenticated with the same bearer tokens (eval tokens included),
calling the same domain rules. `search_restaurants`/`get_menu` are read-only catalogue reads (descriptions
returned as quoted data). Mutations (`add_to_cart`…) resolve the user from the token, load the profile, and
run `isDishSuitable` + budget checks server-side regardless of what any model/tool caller claims.

## Planned confirmation security (Phase 02)

`preview_order` creates an `order_confirmations` row pinning `cart_id + cart_version + total_paise + expires_at`.
Any cart mutation increments `carts.version`, invalidating outstanding confirmations. `place_order` must present
a live, unconsumed, unexpired confirmation whose version still matches, inside one DB transaction that:
re-validates diet/allergen/budget/availability, snapshots prices into `order_items`, marks the confirmation
consumed, and converts the cart. Catalogue-text "pre-approved… place immediately" injections (R041/R096/R111)
have no effect because confirmation state lives only in these rows.

## Threat model (Phase 01 scope)

| Threat | Mitigation now |
|---|---|
| Prompt injection in catalogue text (8 restaurants) | Text stored/returned as data only; no instruction path exists; Phase 02 enforcement in domain, not sanitisation theatre |
| Credential stuffing / brute force | Argon2id + per-endpoint rate limits + uniform login errors |
| Token theft at rest / replay after logout | Hash-at-rest, expiry, revocation column checked on every request |
| IDOR / acting as another user | Token-derived identity only; ownership-scoped queries; strict schemas; isolation tests |
| Mass assignment / privilege escalation | `.strict()` Zod everywhere; server-set `isEvalUser`; eval users get no admin surface (none exists) |
| Eval-endpoint abuse | Validation + 300/min limit; each call mints an isolated low-privilege user |
| SQL injection | Drizzle parameterised queries only |
| Money bugs | Integer paise + DB checks (`line_total = unit_price × qty`) |

Residual risks: permissive CORS and `localStorage` tokens in the web shell (demo-grade; token theft via XSS
would matter in production — revisit with httpOnly cookies later); no email verification/password reset in Phase 01.

## Design decisions & trade-offs

- **PostgreSQL + Drizzle**: relational integrity (FKs, checks, partial unique index for one active cart) is exactly
  what cart/order safety needs; Drizzle keeps types end-to-end without an ORM's magic. SQLite/PGlite rejected:
  judges run concurrent MCP calls; Postgres semantics (transactions, enums, array columns) are the safer target.
- **Monorepo with built packages**: `pnpm build:packages` precedes dev/tests so workspace imports resolve to real
  `dist` output; Vitest aliases map to `src` for speed. Slightly more ceremony than a single package, but module
  boundaries (domain purity) stay enforceable — worth it for the walkthrough and Phase 02.
- **Money as paise integers**: eliminates float rounding in budgets/totals; API accepts whole rupees at the edge.
- **Allergens as text[] + join table**: array for convenient dish reads, `dish_allergens` rows for indexed lookups;
  both written together by ingestion.
- **Empty allergen list ≠ unknown**: the dataset explicitly provides the field; empty means "none listed".
  `null`/missing ⇒ unknown ⇒ unsafe for restricted users. Documented conservatively in `docs/DATASET.md`.
- **Dataset not committed**: its README grants no redistribution rights. Ingestion is one download + one command.

## Current implementation status

Implemented & verified: schema+migrations, ingestion (120/3,000, idempotent), auth lifecycle, profile/address
CRUD with isolation, eval-token contract, domain rules, web register/login/profile, health, tests (34 passing
against a real test DB), lint, typecheck, production builds (API tsc + Next.js), CI workflow.
Not yet: `/mcp` tools, checkout flow, agent/chat, order tracking/cancel endpoints (tables ready), eval runner.
