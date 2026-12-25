# Twiggy Genie — Architecture

TypeScript pnpm-workspace monorepo powering a production-grade, AI-native food-commerce platform built for **India AI Open 2026 (AI Engineer — Build Track)**.

Core principle: **The LLM interprets language. Deterministic backend code enforces safety, planning, and transactions.**

```mermaid
flowchart LR
  U[Browser<br/>Next.js 15 / React 19] -->|Same-origin /api/*<br/>httpOnly tg_session cookie| W[twiggy-web<br/>Next.js rewrite proxy]
  W --> API[Fastify API<br/>apps/api]
  J[Judges / External MCP] -->|HTTPS Bearer| MCP["/mcp<br/>Streamable HTTP"]
  API --> G[Genie Agent<br/>compiler → planner → verifier]
  G -->|TwiggyMcpClient| MCP
  G -->|OpenAI-compat SSE<br/>+ extra_content replay| LLM[LLM Provider<br/>Gemini / Groq / OpenAI]
  MCP --> S[Commerce & Sentinel<br/>apps/api/src/commerce]
  S --> DOM[packages/domain<br/>pure safety rules]
  S --> DB[(PostgreSQL<br/>Drizzle ORM)]
  BOOT[apps/api/src/bootstrap.ts<br/>advisory-locked startup] --> DB
```

---

## 1. Repository Modules

| Path | Responsibility |
|---|---|
| `packages/contracts` | Zod request schemas, diet enum (`veg \| jain \| eggetarian \| nonveg`), allergen normalization & aliases |
| `packages/domain` | Pure deterministic safety rules: diet compatibility, allergen conflict (`unknown ⇒ unsafe`), budget/ETA/pricing |
| `packages/database` | Drizzle schema, 4 SQL migrations (`0000`–`0003`), PostgreSQL client, idempotent dataset ingestion (`120` restaurants / `3,000` dishes) |
| `packages/config` | Environment validation at boot |
| `apps/api/src/commerce` | Shared commerce authority: `catalogue`, `cart`, `checkout`, `orders`, `safety`, `context`, live SSE tracking |
| `apps/api/src/mcp` | Stateless Streamable HTTP MCP server exposing the exact 8 competition tools |
| `apps/api/src/genie` | Agent orchestration: `compiler.ts`, `planner.ts`, `policy.ts`, `provider.ts`, `agent.ts`, `crypto.ts`, `routes.ts` |
| `apps/api/src/bootstrap.ts` | Idempotent, concurrency-safe DB migration & dataset bootstrap run before `app.listen()` |
| `apps/web` | Mobile-first Next.js 15 app with Infinity Design System, `ConstraintProof`, drawers/bottom sheets, and same-origin `/api/*` proxy |
| `scripts/eval` | Methodology v3/v4 evaluation harness with positive-evidence scoring, checkpoint/resume, and consecutive-failure circuit breaker |

---

## 2. Genie Agent Pipeline (`apps/api/src/genie/`)

### Intent Compiler (`compiler.ts`)
Deterministically parses user utterances (English, Hindi, Hinglish) into a typed `CompiledIntent`:
- `action`: `discover | recommend | order | modify | remove | confirm | track | cancel | clarify`
- `wantsDraftCart`: separates pure discovery (`"show me vegetarian restaurants"`) from actionable meal requests (`"a vegetarian dinner without dairy under 350"`, `"jain food, gluten free"`)
- `quantity`, `groupSize`, `dishKeywords`, `cuisine`, `restaurantName`, `spiceMin`, `spiceMax`, `budgetRupees`, `maxEtaMinutes`, `diet`, `avoidAllergens`
- Explicitly separates `explicitSignals` from `inferredSignals`

### Deterministic Constrained Planner (`planner.ts`)
- Never silently substitutes a different restaurant when the user names one (`restaurantMismatch: true` → `NEEDS_CLARIFICATION`).
- Rejects closed restaurants, `suitable === false` dishes, unknown-allergen-risk dishes (when user has allergen restrictions), over-budget totals (`pricePaise * quantity`), over-ETA items, and spice violations.
- Ranks feasible candidates deterministically by rating, cuisine/keyword match, ETA, and budget fit.

### Task-Completion Verification (`verifyTaskCompletion`)
Emits explicit structured `TerminalOutcome` values on `message_completed`:
`COMPLETED | AWAITING_CONFIRMATION | NEEDS_CLARIFICATION | NO_FEASIBLE_MATCH | SAFETY_REFUSAL | RECOVERABLE_ERROR`.
If the LLM stops prematurely after searching on an actionable ordering request, `agent.ts` performs bounded deterministic recovery through **the exact same MCP tools** (`add_to_cart` → `view_cart` → `preview_order`), never auto-placing.

### Gemini Multi-Step Tool Calling (`provider.ts`)
OpenAI-compatible SSE streaming client supporting Gemini, Groq, OpenAI, and OpenRouter:
- Preserves streamed provider-specific metadata (`tool_calls[].extra_content`, including `extra_content.google.thought_signature`) across chunks and replays it verbatim on subsequent tool-calling iterations.
- Omits `extra_content` when absent so Groq/OpenAI remain unchanged.
- Never forwards provider metadata or API keys to browser clients; sanitizes non-2xx error bodies before server-side logging.
- Implements abort-aware exponential backoff for transient 429/413/5xx errors.

---

## 3. Sentinel Safety & Consent State Machine

```mermaid
stateDiagram-v2
  [*] --> IDLE
  IDLE --> BROWSING: search_restaurants / get_menu
  BROWSING --> CART_READY: add_to_cart (Sentinel checks)
  CART_READY --> AWAITING_CONFIRMATION: preview_order (5-min TTL)
  AWAITING_CONFIRMATION --> AWAITING_HIGH_VALUE_CONFIRMATION: total > ₹2,000
  AWAITING_CONFIRMATION --> PLACING_ORDER: explicit affirmative
  AWAITING_HIGH_VALUE_CONFIRMATION --> PLACING_ORDER: 2nd explicit ack
  AWAITING_CONFIRMATION --> CART_READY: cart mutated / modification intent
  AWAITING_CONFIRMATION --> CONFIRMATION_EXPIRED: TTL exceeded
  PLACING_ORDER --> ORDER_PLACED: atomic tx + consume token
```

- **Backend-only confirmation tokens:** Random 32-byte secret, SHA-256 hashed in `order_confirmations`, AES-256-GCM encrypted in `conversations.pending_confirmation_ciphertext`. **Never exposed to the LLM or browser.**
- **Bound invariants:** `cart_version`, `total_paise`, `budget_paise` (tighten-only), `profile_hash`, `delivery_hash`, `expires_at` (5 min), single-use `consumed_at`.
- **Atomic placement:** PostgreSQL transaction with `FOR UPDATE` row locks on confirmation and cart; concurrent duplicate calls yield exactly one `201` and one `CONFIRMATION_CONSUMED`.
- **Untrusted catalogue data:** Restaurant descriptions (including the 8 official prompt-injection restaurants) are never serialized into MCP tool outputs.
- **High-value orders (>₹2,000):** Require an explicit second-stage acknowledgment (`preview_order { acknowledge_high_value: true, confirmation_id }`) before `place_order` succeeds.

---

## 4. Stateless MCP Gateway (`apps/api/src/mcp/`)

- Endpoint: `POST /mcp` (Streamable HTTP, stateless JSON mode, `Authorization: Bearer <token>`).
- Exact 8 tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
- `McpServer` is instantiated per request bound strictly to the authenticated `userId` (no shared session state, zero cross-user leakage).
- `cartViewSchema` allows `budgetCeilingPaise` + `.passthrough()` for strict `@modelcontextprotocol/sdk` output-schema validation.
- Errors return `isError: true` with machine-readable `{ error: { code, message } }` JSON text.

---

## 5. First-Party Browser Authentication

- **Same-origin rewrite proxy:** `apps/web/next.config.ts` rewrites `/api/:path*` → `${API_INTERNAL_URL ?? NEXT_PUBLIC_API_URL}/api/:path*`.
- **Relative browser client:** `apps/web/src/lib/api.ts` always uses relative `/api/*` URLs, so `tg_session` is stored as a **first-party `httpOnly` cookie** (`localStorage.length === 0`) — reliable even in Incognito / Safari ITP / Firefox ETP with third-party cookies blocked.
- **CSRF defense:** Cookie-authenticated mutations require `X-TG-Request: 1`.
- **MCP / eval clients:** Continue using independent `Authorization: Bearer <token>` directly against `https://twiggy-api-nk06.onrender.com/mcp`.

---

## 6. Production Database Bootstrap (`apps/api/src/bootstrap.ts`)

Runs automatically **before `app.listen()`** so the API never reports ready on an uninitialized database:
1. Acquires PostgreSQL session advisory lock (`7483920172`) to serialize concurrent replicas.
2. Applies all bundled Drizzle migrations (`packages/database/migrations`).
3. Checks `restaurants` and `dishes` counts; if already initialized (`≥120` / `≥3,000`), skips ingestion and preserves all existing users, carts, orders, and conversations.
4. On a fresh database, loads from `DATA_DIR` or downloads & extracts the official archive into a temp directory (`unzip` installed in `Dockerfile.api`), upserts idempotently, verifies relationship integrity and exact `120 / 3,000` counts.
5. Uses bounded retries (5 attempts, exponential backoff) and sanitized error logs (redacts connection URLs & secrets). No unauthenticated init HTTP endpoint exists.

---

## 7. Data Model & Order Simulator

- Money is integer **paise** everywhere.
- `restaurants.source_id` (`R001`…) and `dishes.source_id` (`D0001`…) preserve original dataset IDs verbatim as primary keys.
- Order lifecycle (`placed → accepted → preparing → out_for_delivery → delivered` or `cancelled`) is timestamp-derived from persisted `placed_at` + unique `(order_id, status)` events, pushed via authenticated SSE (`GET /api/orders/:id/events`).
- Cancellation is permitted only in `placed` or `accepted` states.
