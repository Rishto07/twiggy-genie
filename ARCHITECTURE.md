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

## Phase 06 additions

- **Hinglish**: deterministic normalisation before every constraint/consent extractor (same safety rules; ambiguous affirmatives are never consent).
- **Live order tracking**: `GET /api/orders/:id/events` authenticated SSE; the authoritative simulator is read/advanced server-side and the stream only reports persisted state (restart-safe, ownership-scoped, ends on terminal status). The web tracking page subscribes and falls back to refresh.
- **Preference memory**: derived solely from the user's own orders, inspectable at `GET /api/preferences/derived`, disableable (`DELETE /api/preferences/memory`, `profiles.preference_memory_enabled`). "Order my usual" rebuilds the cart through MCP with full revalidation; it never reorders without preview + consent.
- **Voice input (web)**: Web Speech API with visible recording state, stop/cancel, editable transcript (never auto-sent), optional speech synthesis with mute; unsupported browsers get an explicit fallback.
- **Evaluation methodology v2**: positive-evidence scoring per case class; the Phase 05 evidence re-scores 10/19/11 (PASS/FAIL/NEEDS_RERUN) versus the reported 39 PASS, which had accepted vacuous no-ops. Old artifacts preserved.
- **Deployment artifacts**: Dockerfiles for API and web, `render.yaml` blueprint, `docs/DEPLOYMENT.md`. Public deployment is blocked here (no hosting credentials) and is not claimed.

## Current implementation status

Implemented & verified (Phase 05): everything in Phase 04 plus request-constraint persistence
(diet/allergens/ETA/spice), ETA revalidation at checkout, a unified pending-reply consent classifier,
invariant/property tests, and a reproducible evaluation harness with checkpoint/resume and an adversarial
suite. **156 Vitest + 5 Playwright passed.** Live-LLM NL evaluation remains **BLOCKED on a missing provider
key**; the harness writes BLOCKED reports (`evals/`) rather than estimates. Constraint ownership:
commerce enforces profile diet/allergens, availability, cart ceiling and confirmation integrity;
the agent layer manages request-scoped constraints (persisted per conversation and clamped into every
tool argument) and consent elicitation.

## Phase 04 Genie (`apps/api/src/genie/`)

`provider.ts` (OpenAI-compatible streaming tool-calling; Gemini/Groq/OpenRouter/OpenAI by env),
`policy.ts` (deterministic budget extraction, consent classification, ambiguity guards),
`agent.ts` (loop + interception + placement), `crypto.ts` (AES-256-GCM pending-token encryption),
`routes.ts` (conversation CRUD + SSE). The LLM loop discovers the user's real MCP tools via
`TwiggyMcpClient` but `place_order` is filtered out — placement happens only through the consent
controller (`executePlacement`): transactional state claim → optional high-value stage advance →
MCP ack (if HV) → MCP place. Pending tokens are encrypted at rest, stripped from model/UI streams,
and bound to cart version through the Phase 02 confirmation itself. Browser auth: httpOnly cookie +
`X-TG-Request` CSRF header; MCP/REST bearer paths untouched. Sequence/state diagrams in `docs/GENIE.md`.

## Phase 03 MCP gateway (`apps/api/src/mcp/`)

```mermaid
sequenceDiagram
  participant C as MCP client (judge/agent)
  participant G as /mcp gateway (per-request)
  participant S as Commerce services
  participant DB as PostgreSQL
  C->>G: POST /mcp tools/call (Bearer)
  G->>G: authenticateBearer (hash lookup)
  G->>S: service(userId from token, snake_case args mapped)
  S->>DB: Sentinel checks + tx
  DB-->>S: rows
  S-->>G: typed view / CommerceError(code)
  G-->>C: structuredContent (+text) or isError JSON text
```

Request lifecycle: authenticate (401 JSON-RPC `-32001` on failure) → build a fresh `McpServer` bound to
that userId → stateless `StreamableHTTPServerTransport` (`sessionIdGenerator: undefined`,
`enableJsonResponse: true`, DNS-rebinding protection with per-request Host + configured Origins) →
SDK-validated tool dispatch → shared services. Session model: none — statelessness is precisely why
cross-user leakage/session fixation have no surface; horizontal scaling needs no sticky sessions.
Tool dispatch maps snake_case externals to internal contracts, catches `CommerceError` into
`isError` results (JSON text, no `structuredContent` — SDK clients would otherwise validate it against
the success schema and mangle codes; verified live), and maps unexpected errors to a sanitised
`INTERNAL_ERROR`. Confirmation sequence is the Phase 02 protocol unchanged, with the high-value
second stage exposed as `preview_order {acknowledge_high_value:true, confirmation_id}` — no ninth tool.
Prompt-injection containment: catalogue descriptions are never serialised into MCP output, and every
mutation re-runs Sentinel checks, so injected text has neither a channel nor authority. Full tool
reference: `docs/MCP.md`. Trade-off accepted: stateless JSON mode offers no server-push (notifications/
sampling unsupported and not claimed); GET without SSE Accept returns 406.

## Phase 02 commerce engine (`apps/api/src/commerce/`)

Services (shared by REST now, MCP in Phase 03 — one source of truth):
`catalogue` (search/menu), `cart`, `checkout` (preview/confirm/place), `orders` (lifecycle/cancel/track),
plus `context` (authenticated user + delivery context) and `safety` (Sentinel gate). Routes are thin
Zod-parse → service → coded-error translations in `routes.ts`.

### Search semantics
Dish-driven grouping: restaurants match when ≥1 dish survives all filters. Effective diet =
stricter(profile, query) (`jain < veg < eggetarian < nonveg`); query allergens union with profile allergens;
unknown-allergy dishes excluded whenever any allergen restriction is active. Closed restaurants excluded
unless `includeUnavailable=true` (then `available:false` and unpurchasable). Deterministic sort
(rating/ETA/price, then source id) + pagination. Restaurant `description` is **never forwarded** — only
structured facts, so injection text has no channel into agent context.
Availability for ordering = dataset `is_open` flag (the time-of-day `open_hours` window is informational:
judge run times vary, and `is_open` is the field the dataset README ties to order-taking).

### ETA model
`ETA = max(prep_minutes of items) + travel`, travel from Haversine distance at 25 km/h clamped to
[5,45] min, total clamped [10,90] min. Distance source, in priority order: saved address coordinates
(`address`) → user-city centroid (`city_centroid`, e.g. eval users with city but no address) →
fixed 15-min default (`default_estimate`). Returned with every estimate; `maxEtaMinutes` filters on it.
Same inputs ⇒ same ETA (tested).

### Pricing
No delivery fee or tax exists in this simulation (not invented): breakdown fields are explicit zeros,
`total = subtotal`, integer paise, INR. Prices are read from the DB at mutation/preview/placement —
client-supplied prices/totals are never accepted (schemas have no such fields).

### Cart semantics
One restaurant per cart → explicit `CART_CONFLICT` with the current restaurant id (never silent swap).
Every successful mutation increments `carts.version` inside the same transaction; rejected operations
change nothing (tested). Safety re-runs on add and on quantity increase paths; budget (profile ceiling)
is enforced at add/set/preview/place.

### Confirmation protocol
`preview` revalidates everything, then stores SHA-256(token) with cart id+version, total, effective budget
(`min(profile, request)` — a request can only tighten), `profile_hash` (diet/allergens/budget/city) and
`delivery_hash` (delivery context + restaurant). TTL 5 min (`CONFIRMATION_TTL_MS`). Placement locks the
confirmation and cart rows (`FOR UPDATE`), checks single-use/expiry/version/both hashes, revalidates
safety/availability, and recomputes totals from **current** prices — any drift ⇒ `CONFIRMATION_STALE`.
High-value (>₹2,000): preview sets `requiresHighValue`; placement refuses until the distinct
high-value-confirmation call records acknowledgment. Trust boundary (honest): the backend cannot
cryptographically prove a human said "yes" — for Genie, conversation logic must obtain explicit consent;
for MCP clients, possession of the token + the recorded second-stage call is the enforced credential.

### Atomic placement & concurrency
One DB transaction: lock confirmation → lock cart → revalidate → insert order + item snapshots + `placed`
event → consume confirmation → convert cart. Concurrent duplicate placements serialise on the confirmation
row lock: exactly one 201, the other `CONFIRMATION_CONSUMED` (tested with real Postgres `Promise.all`).

### Lifecycle simulator
Stages are due at fixed fractions of a configurable cycle (`ORDER_SIM_CYCLE_MS`, default 120 s:
accepted 15%, preparing 40%, out_for_delivery 70%, delivered 100%) after persisted `placed_at`.
`advanceLocked` materialises due stages as events (unique `(order,status)` index + row lock make duplicates
impossible) whenever an order is read/cancelled, and a 5 s server ticker calls the same function —
the ticker is a convenience, never the source of truth, so restarts recover trivially (tested).
**Cancellation policy:** only `placed`/`accepted` (before preparation); terminal states reject.

### Auth hardening (Phase 02)
CORS restricted to `CORS_ORIGINS` (default localhost:3000 web origins; bearer API/MCP clients unaffected,
no credentialed wildcard). Authenticated responses carry `Cache-Control: no-store`. Web still keeps the
bearer token in `localStorage` — documented demo-grade choice: the production model is httpOnly Secure
SameSite cookies for browser sessions while API/MCP keep bearer tokens; swapping the web store later does
not touch the eval/MCP bearer contract.
