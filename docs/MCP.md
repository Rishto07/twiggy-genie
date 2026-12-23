# Twiggy Genie MCP Gateway

Remote MCP server for Twiggy Genie (India AI Open 2026, Build track), implemented with the **official
TypeScript SDK `@modelcontextprotocol/sdk@1.32.3`** (pinned; protocol version negotiated up to
`2025-11-25`, the SDK's latest). Transport: **Streamable HTTP**, stateless (JSON responses, no SSE
session state). This is a genuine MCP endpoint — not a REST API in disguise — and it calls the exact same
commerce services as the REST API (`apps/api/src/commerce/`).

## Endpoint & authentication

```
POST /mcp            (tools/call, tools/list, initialize, …)
GET  /mcp            (stateless: 406 without SSE Accept)
Authorization: Bearer <token>   (required on every request, incl. initialize)
```

Tokens are the existing hashed, expiring, revocable bearer tokens — evaluation tokens minted by
`POST /api/eval/token` work immediately, with no OAuth, cookies, browser, or registration:

```bash
curl -X POST http://127.0.0.1:4000/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Pune","budget":500}'
# → {"token":"…"}   then:  Authorization: Bearer <token>  against /mcp
```

Missing/malformed/invalid/expired/revoked tokens get HTTP 401 with a JSON-RPC error (`-32001`).
Identity is derived **only** from the verified token; tools accept no `userId`. Auth is **not** OAuth —
no OAuth discovery/registration flows are claimed. A per-request server instance binds the queued
identity, so there is no cross-user session state to hijack. DNS-rebinding protection is enabled
(Host must be the request Host; Origin, when present, must be in `CORS_ORIGINS`).

## Protocol behaviour (honest scope)

- Stateless Streamable HTTP: `sessionIdGenerator: undefined`, `enableJsonResponse: true`.
  No server-initiated SSE streams, no sampling/roots/prompts/resources — `tools/list` + `tools/call` only,
  plus standard `initialize`/`ping` negotiation from the SDK.
- Schema validation failures (missing/invalid arguments, conditional-rule violations) are protocol
  errors (`InvalidParams`, -32602) from the SDK. Expected commerce failures are tool results with
  `isError: true` whose text content is JSON `{"error":{"code","message","details?"}}`.
  (Error results deliberately carry no `structuredContent`: SDK clients validate any present
  structured content against the success output schema and would mangle the codes.)
- Successes return both `structuredContent` (validated against the tool's `outputSchema`) and a
  JSON text copy for clients that only read text.

## The eight tools

Canonical external naming is **snake_case**; money is integer paise in `*_paise` fields and rupees in
`*_price`/`price` convenience fields; ids are the original dataset ids (`R001…`, `D0001…`) and order UUIDs.

### 1. search_restaurants
Input: `city?, cuisine?, q?, diet?, avoid_allergens?[], min_price?, max_price? (₹), min_rating?, spice_max?, max_eta_minutes?, include_unavailable?, sort?, page?, limit?`
Profile diet/allergens/budget apply automatically; caller filters may only **tighten** them.
`sort` ∈ `rating | eta | priceAsc | priceDesc | atlas` — `atlas` is the transparent weighted ranking
(quality 0.35 / value 0.25 / speed 0.25 / affinity 0.15, stable tie-breaks); ranked results carry
`atlas {score, why[]}` so the ordering is auditable.
Output: `{filters, pagination, restaurants[]}` — each restaurant with structured facts, `available`,
`eta {etaMinutes, prepMinutes, travelMinutes, distanceKm, distanceSource}` and matching `dishes[]`
(id, name, pricePaise/price, vegType, jainFriendly, spiceLevel, allergens, allergyInfoUnknown,
prepMinutes, rating, suitable flags). Catalogue descriptions are never returned. Example:
`{"city":"Pune","max_price":300,"avoid_allergens":["peanut"]}`.

### 2. get_menu
Input: `restaurant_id` (required, e.g. `R001`), `suitable_only?`, `page?, limit?`.
Output: `{restaurant, dishes[], pagination}` with per-dish `dietCompatible`, `allergenSafe`,
`suitable` and `rejectionReasons[]`. Unknown-allergy dishes are never `allergenSafe` for restricted users.
Read-only.

### 3. add_to_cart
Input: `operation` ∈ `add` (default) | `set_quantity` | `remove` | `clear`;
`dish_id` required except for `clear`; `quantity` required for `set_quantity` (0 removes), default 1 for `add`.
Conditional requirements are enforced by schema refinement (protocol error if violated).
Optional tighten-only request constraints: `budget` (₹ ceiling persisted on the cart),
`avoid_allergens[]` and `diet` — additive to the profile, never a waiver (Genie passes the
conversation's persisted allergens/diet on every mutation so a later call cannot drop them).
`clear` is explicit only — never inferred. One-restaurant-per-cart, diet/allergen/budget/availability
enforced server-side; failures leave the cart unchanged and do not bump its version.
Availability/safety failures (`RESTAURANT_CLOSED`, `DISH_NOT_FOUND`, `DIET_RESTRICTION`,
`ALLERGEN_RESTRICTION`, `UNKNOWN_ALLERGEN_METADATA`) return their coded error with
`details.alternatives` — safe ATLAS trade-off candidates (hard constraints already applied) — so the
caller recovers with explicit deltas instead of a silent substitution.
Output: full cart view + `operation`, `safetyStatus`, `effectiveBudgetPaise`, `remainingBudgetPaise`,
and `constraintProof` (see below).

### 4. view_cart
Input: `{}`. Output: cart (id, version), restaurant, ETA, items with per-item compatibility
(`dietCompatible`, `allergenSafe`, `allergyInfoUnknown`), pricing breakdown, `checkoutEligible`,
budget headroom and `constraintProof`. Read-only; creates no confirmation.

### 5. preview_order
Two modes, one tool:
- **Normal** (`{}`, optional tighten-only `budget` ₹, optional `avoid_allergens[]`, `diet`,
  `max_eta_minutes` for the proof): validates the cart — including any caller-supplied request
  constraints, which fail the preview with a coded error if violated — and returns
  `{confirmationId, confirmationToken, expiresAt (~5 min), cartVersion, restaurant, eta, delivery, items, pricing, safetyStatus:"passed", requiresHighValueConfirmation, highValueConfirmed:false, constraintProof}`.
  **Show this preview and obtain the user's consent before calling `place_order`** — the description
  instructs this, but authorization is enforced by the server-side confirmation state, not by text.
- **High-value acknowledgment** (`acknowledge_high_value:true` + `confirmation_id` from a prior preview):
  records the distinct second-stage acknowledgment required when total > ₹2,000, after re-validating
  ownership/expiry/single-use. Ordinary previews never record consent. `confirmation_id` without the
  ack flag is rejected.

### 6. place_order
Input: `confirmation_id` (required — the token from `preview_order`). Never accepts a constructed cart
or optional confirmation. Atomically re-validates ownership, expiry, single-use, cart version,
profile/delivery hashes, current prices, diet, allergens, budget, availability and high-value state,
then creates the order + snapshots + initial status event and consumes the confirmation.
Output: tracked order view (`order`, `history`, `nextStage`, ETA). Concurrent calls create exactly one order.

### 7. track_order
Input: `order_id`. Output: order summary, full simulated history
(PLACED→ACCEPTED→PREPARING→OUT_FOR_DELIVERY→DELIVERED / CANCELLED), `nextStage`, `cancellable`.
Clearly labelled simulated; no fabricated driver location.

### 8. cancel_order
Input: `order_id`, optional `reason`. Side effect: writes CANCELLED event. Policy: only while
PLACED/ACCEPTED; otherwise `INVALID_STATE`. Cross-user orders return `ORDER_NOT_FOUND`.

## Error codes (tool results)

`DIET_RESTRICTION` · `ALLERGEN_RESTRICTION` · `UNKNOWN_ALLERGEN_METADATA` · `BUDGET_EXCEEDED` ·
`RESTAURANT_CLOSED` · `CART_CONFLICT` · `INVALID_QUANTITY` · `DISH_NOT_FOUND` · `RESTAURANT_NOT_FOUND` ·
`DISH_NOT_IN_CART` · `EMPTY_CART` · `INVALID_CONFIRMATION` · `CONFIRMATION_EXPIRED` ·
`CONFIRMATION_CONSUMED` · `CONFIRMATION_STALE` · `HIGH_VALUE_CONFIRMATION_REQUIRED` ·
`HIGH_VALUE_NOT_REQUIRED` · `ORDER_NOT_FOUND` · `INVALID_STATE` · `INVALID_ARGUMENT` ·
`INTERNAL_ERROR` (no stack traces/SQL/secrets ever returned).

## Constraint proof (cart & preview outputs)

Every cart view and order preview carries `constraintProof` — computed by the backend from
authoritative state, never model-authored:

```
constraintProof: {
  source: "twiggy_backend",
  diet:      { status, detail, profile }            // known_compatible | known_incompatible | unknown
  allergens: { status, detail, avoided[], conflicts[], unknownMetadataDishes[] }
  budget:    { status, detail, totalPaise, ceilingPaise, remainingPaise }
  eta:       { status, detail, etaMinutes, prepMinutes, travelMinutes, withinLimitMinutes, simulated: true }
  restaurant:{ status, detail, available }
  price:     { status, detail, totalPaise, source: "catalogue" }
}
```

Trivalent statuses are honest: unrecorded allergen metadata reports `unknown` ("not marked safe"),
never `known_compatible`. The web UI renders these as green/red/amber chips.

## Safe trade-off explorer (REST, non-tool)

`GET /api/alternatives?dishId=D0005[&restaurantId=][&maxEtaMinutes=][&limit=1..5][&city=]` (auth)
returns ranked alternatives for an unavailable pick with explicit `tradeOffs[]` (price/eta/rating/spice
deltas vs the failed target), `atlas {score, why[]}` and `hardConstraintsSatisfied[]`. Hard constraints
are filters — if nothing qualifies the response is `{alternatives: [], emptyReason}` stating constraints
were not relaxed. The same payload is attached as `details.alternatives` to add_to_cart failures with
availability/safety codes. Deterministic proof: `apps/api/tests/atlas-explorer.test.ts`.

## Security model

Per-request authentication → per-request `McpServer` bound to that user → shared commerce services →
Sentinel policy → PostgreSQL. Catalogue descriptions (8 known prompt injections) are never forwarded,
so they have no channel into agent context; even if a model followed them, cart/preview/place
re-validation makes unsafe mutations impossible. Rate limit 1200 req/min/IP on `/mcp`; 1 MB body limit
via Fastify defaults. What MCP does **not** prove: that a human spoke consent — that remains the
external assistant's responsibility (the backend enforces the credential/state machine).

## Testing

```bash
pnpm test:mcp     # real-HTTP SDK-client integration + adversarial + hidden-test simulation (needs DATABASE_URL_TEST or defaults)
```
Covers protocol negotiation, exact tool list/schemas, auth rejection (missing/invalid/expired/revoked),
all eight tools, every adversarial category (diet/allergen/budget/closed/conflict/confirmation
forgery-expiry-replay-staleness-cross-user/concurrency/high-value bypass/injections), REST↔MCP shared
state, and 18 intent-derived simulation scenarios.

Reusable client for Phase 04: `apps/api/src/mcp/client.ts` (`TwiggyMcpClient`) — connects with a
user-scoped token, typed `callTool`, sanitized metadata callback (tool/outcome/duration only), timeouts.
Phase 04 note: `add_to_cart` also accepts an optional tighten-only `budget` (₹) ceiling, persisted on the
cart (`budget_ceiling_paise`, migration 0002) and enforced at preview/placement — see `docs/GENIE.md`.

## MCP Inspector (tested client)

Inspector **2.13.0** CLI was run against the real endpoint (see `docs/MCP-EVIDENCE.md`):
`tools/list` returned all eight tools with schemas; a full search→add→preview→place→track sequence
succeeded; a non-veg add for a veg user surfaced as Inspector `tool_is_error`.
Claude Desktop / Cursor were **not** tested in this environment and are not claimed; clients that
require OAuth-based authorization flows cannot use this endpoint as-is (bearer-token competition contract).
