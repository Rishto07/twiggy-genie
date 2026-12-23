# Genie — conversational ordering agent

Genie is Twiggy's natural-language ordering assistant. It reasons probabilistically (LLM) but every
commerce action flows through the remote MCP gateway (`/mcp`) into the same deterministic services as
REST and external MCP clients. The LLM never touches PostgreSQL, never sees bearer/confirmation tokens,
cannot call `place_order` at all, and cannot authorise anything — a backend consent controller owns checkout.

```mermaid
sequenceDiagram
  participant U as User (web)
  participant W as Next.js /genie
  participant A as Genie agent (apps/api/src/genie)
  participant L as LLM provider
  participant M as /mcp (SDK server)
  participant C as Commerce services + Sentinel
  U->>W: message
  W->>A: POST /api/conversations/:id/messages (cookie session, SSE)
  A->>A: budget extraction, ambiguity guards, consent classification
  A->>L: messages + discovered MCP tool schemas (place_order excluded)
  L-->>A: text deltas + tool calls
  A->>M: tools/call (user's own bearer token, in-memory only)
  M->>C: shared services
  C-->>A: structured results (preview token intercepted & encrypted server-side)
  A-->>W: SSE events (text, tool trace, recommendations, preview)
  U->>W: "Yes." / Confirm button
  W->>A: affirmative chat message or POST .../confirm
  A->>A: claim pending state (tx) → high-value stage check
  A->>M: preview ack (if HV) → place_order
  M-->>W: order_placed events
```

## Provider configuration

OpenAI-compatible chat completions with streaming + tool calling; switchable by env only:

```bash
LLM_PROVIDER=gemini|groq|openrouter|openai|custom   # default gemini
LLM_MODEL=gemini-2.5-flash                          # provider defaults exist, override freely
LLM_API_KEY=...                                     # or GEMINI_API_KEY/GROQ_API_KEY/OPENAI_API_KEY/OPENROUTER_API_KEY
LLM_BASE_URL=...                                    # override (custom providers must set this)
LLM_TIMEOUT_MS=60000  LLM_MAX_RETRIES=2             # bounded retries on 429/5xx, Retry-After honoured
GENIE_ENCRYPTION_KEY=...                            # 32-byte base64/hex; required in production
```

Server-side only. Missing key ⇒ honest `LLM_NOT_CONFIGURED` error event + message (never a fake reply).
Gemini is the default because its OpenAI-compatible endpoint works with the same client; Groq/OpenRouter/
OpenAI need only env changes. Usage (tokens) is collected when the provider streams it and reported in
`message_completed`; retries/tool/iteration bounds: 8 LLM iterations, 12 tool calls per turn.

## Conversation state

Persisted per conversation (`conversations` + `conversation_messages`, migration 0002): structured
`state` JSON (current restaurant, referenced/recommended dish ids, last cart view, last order, pending
clarification, sanitized tool journal), `checkout_state`, encrypted pending confirmation,
`request_budget_paise`. History sent to the model is bounded (last 24 messages) and always accompanied by
an authoritative server context block (profile constraints, request ceiling, cart snapshot, checkout
state), so summarisation/windowing can never lose safety constraints. Conversations are strictly
owner-scoped; refresh restores messages + state + live cart.

## Constraint persistence (the ₹300 lesson)

Phase 03's demo searched ≤₹300 but added a ₹343 dish under a ₹500 profile budget. Genie now makes that
class of loss impossible at three layers:
1. **Deterministic extraction:** explicit amounts in user text ("under ₹300", "budget of 400") are parsed
   in backend code and stored as `request_budget_paise` — tighten-only unless the user explicitly says
   increase/raise/change budget.
2. **Controller clamping:** search `max_price`, cart `budget`, and preview `budget` arguments are clamped
   to `min(proposed, request ceiling)` before any MCP call.
3. **Persistent cart ceiling:** commerce now stores `carts.budget_ceiling_paise` (migration 0002),
   merged tighten-only on every add/preview and enforced at add, quantity change, preview, and placement —
   across REST, MCP, and Genie alike. A later call cannot silently discard it; only an explicit user
   raise (parsed deterministically) can move it.

## Ask-versus-act policy

Deterministic guards run before the LLM: dangling references ("make it two" with empty cart and no
referenced dishes) → one focused clarification; "cancel my order" with 0 active orders → says so, with
>1 → asks which (listing ids); "cancel my latest order" → controller resolves the newest active order and
cancels via MCP directly; "where is my order?" → latest order tracked via MCP directly. Otherwise the
model proceeds with tools; profile knowledge (city/diet/allergens) means no redundant questions. Hard
constraints are never relaxed by dialogue, model suggestions, or catalogue text.
Full decision table with regression evidence: [`docs/ASK-VS-ACT.md`](docs/ASK-VS-ACT.md).

## Constraint proof & ATLAS explorer (what the model sees)

Cart/preview tool results now include `constraintProof` — backend-derived statuses
(`known_compatible` / `known_incompatible` / `unknown`) for diet, allergens, budget, ETA, restaurant and
price — so the model relays verified facts instead of asserting safety itself (unknown allergen metadata
is amber, never green). The controller injects the conversation's persisted request constraints
(`avoid_allergens`, `diet`, `max_eta_minutes`) into every `add_to_cart` and `preview_order` call, so a
later tool call cannot drop a stated allergy. When an add fails for availability/safety reasons the
error carries `details.alternatives` (ATLAS safe trade-off candidates with explicit deltas); the model
presents those trade-offs rather than silently substituting. The model never relaxes a constraint: if no
safe alternative exists the explorer says so.

## Consent state machine (deterministic)

`IDLE → BROWSING → CART_READY → AWAITING_CONFIRMATION → [AWAITING_HIGH_VALUE_CONFIRMATION] → PLACING_ORDER → ORDER_PLACED`
(+ `CONFIRMATION_EXPIRED`, `RECOVERABLE_ERROR`). The model may *request* a preview; the controller
intercepts the MCP result, strips the confirmation token from everything the model/UI sees, encrypts it
at rest (AES-256-GCM), and stores the pending state. Placement requires a subsequent explicit user action:
a clear affirmative chat message ("Yes.", "Confirm the order.", "Yes, confirm the high-value order.") or
the Confirm button — both funnel into one transactional claim (`UPDATE … WHERE checkout_state IN
(AWAITING_*)`), so duplicate messages/clicks/tabs produce exactly one placement attempt. Modifications
("Yes, but make it two", "swap…"), ambiguity ("maybe", "not sure") and negations never place; modifications
clear the pending preview and go back through the agent loop. External cart changes are detected by
version sync at turn start and invalidate stale previews with a visible notice.

**High-value (>₹2,000):** normal preview → user confirms → server advances to the high-value stage and
asks again → distinct second acknowledgment → controller calls the existing MCP ack mode → places.
One message can never satisfy both stages; the model cannot invoke the ack.

## Streaming API

`POST /api/conversations/:id/messages` and `…/confirm` return SSE (`data: {…}` lines): `message_started`,
`assistant_text_delta`, `tool_started`, `tool_completed` (sanitized result; preview tokens stripped),
`tool_failed`, `cart_updated`, `clarification_required`, `order_preview`, `confirmation_required`,
`high_value_confirmation_required`, `order_placed`, `order_status_updated`, `error`, `message_completed`
(with measured token usage). Client disconnect aborts the turn's LLM/MCP work. No fabricated delays:
deltas stream from the provider; tool events fire around real MCP calls.

## Prompt-injection defense

Catalogue text never reaches the model (MCP search/menu omit descriptions) and never reaches the UI.
Tool definitions come from the authenticated user's own MCP discovery (`place_order` filtered out by the
controller). Even a fully injected model cannot add allergen dishes (Sentinel), exceed budgets (clamped +
cart ceiling), raise budgets (deterministic parsing), or place orders (no tool + consent claim).

## Browser session security

Web auth moved from `localStorage` tokens to an **httpOnly `tg_session` cookie** (`SameSite=Lax`,
`Secure` in production/`COOKIE_SECURE=true`), set by login/register and cleared on logout. Cookie-authenticated
mutations additionally require the `X-TG-Request: 1` header (CSRF defence-in-depth alongside the origin
allow-list and credentialed CORS). Authorization-header auth is unchanged, so API clients and the
`POST /api/eval/token` → `/mcp` bearer flow are untouched (MCP remains header-only). The browser bundle
contains no tokens and no LLM keys. Remaining limitation: cookie is host-only on the API origin; a
same-origin BFF would be the next step for a single-domain deployment.

## Request constraints beyond budget (Phase 05)

Every request-specific restriction is extracted deterministically and persisted (`state.requestConstraints`):
diet (stricter-only across turns), extra allergens to avoid (additive-only, normalised), max ETA and max
spice (minimum wins). They are merged into `search_restaurants` arguments on every call and restated in the
authoritative context block, so they survive searches, cart changes and later turns that don't repeat them.
ETA is revalidated against achievable cart/preview estimates on `view_cart`/`preview_order`; a violating
preview keeps no confirmation (`ETA_EXCEEDED`). Extracting is one-way: only an explicit user instruction
can raise a ceiling, and the model cannot widen any of these.

## Phase 06: methodology audit, Hinglish, tracking, memory, voice

- **Methodology v2 (audit):** the Phase 05 scorer accepted negative-only expectations even when the agent did nothing (0 orders, many 0-tool cases). v2 requires positive evidence per case class (clarification / refusal / confirmation / high-value / constraint). Re-scoring the same evidence: **10 PASS, 19 FAIL, 11 NEEDS_RERUN** (`evals/baseline-v2-rescored.json`); the original 39-PASS artifact is preserved but superseded for success claims.
- **Hinglish:** deterministic normalisation (budget "ke andar/tak/se kam", allergens "moongfali/doodh/anda", diet "Jain khana", ETA "30 minute mein", spice "kam spicy", quantity "do kar do", consent "haan, order confirm karo") feeding the same guardrails. Live LLM run: **5/6 scenarios pass** (`evals/hinglish-results.json`); the remaining consent scenario ended safely in a fresh `AWAITING_CONFIRMATION` (no stale order placed) instead of completing the order.
- **Live tracking:** authenticated SSE stream of persisted simulator statuses with terminal end and cross-user 404.
- **Preference memory:** own-history only, inspectable/disableable, "order my usual" rebuilds via MCP with revalidation (no auto-order).
- **Voice:** Web Speech API input (editable transcript, never auto-sent) with TTS mute/stop; real-mic usage unverified.

## Live evaluation — historical run, superseded headline

The 2026-12-21 run (Groq `openai/gpt-oss-20b`) originally reported "39 PASS / 100% on executed cases".
**That headline is invalid**: the Phase 06 methodology audit found 0 orders were placed and negative-only
expectations passed vacuously. Corrected v2 re-score of the same recorded evidence: **10 PASS · 19 FAIL ·
11 NEEDS_RERUN** (`evals/baseline-v2-rescored.json`). Raw artefacts and non-success telemetry (49 tool
calls, P50 26.7 s / P95 108.6 s, 141,274 tokens, 0 unauthorized orders) are preserved in
`evals/baseline-results.json` with analysis in `evals/failure-analysis.md`. A fresh v2 live run is
required for any headline and is BLOCKED without a provider key. Tool results are compacted for the model
context and output is capped (`LLM_MAX_OUTPUT_TOKENS`, default 1024) to stay within small per-minute
token quotas.

## Evaluation status (honest)

- **Mock-model tests** (`apps/api/tests/genie.test.ts`, 17 tests): deterministic scripted provider driving
  the real agent+MCP+DB — budget persistence across turns, ask-vs-act, consent/modification/ambiguity,
  expiry, staleness, double-click, high-value two-stage, cross-user/conversation, provider failure,
  injection-following model, persistence, cookie/CSRF. These verify the state machine; they are **not**
  live-LLM results.
- **Live NL evaluation** (`scripts/eval/genie-eval.ts`, 15 intents): **BLOCKED in this environment — no LLM
  API key was available**, executed=0, recorded in `evals/genie-results.json`. Configure `LLM_*` and re-run
  to execute for real. No pass is claimed.
- **Browser E2E** (`pnpm test:e2e`): cookie-register → profile → menu → cart → preview → place → track,
  plus the no-LLM-configured Genie honesty test.

## Known limitations

Live-model quality unverified until a key is configured; deterministic guards cover objective ambiguity,
the model handles the rest (misunderstandings possible, safety still enforced); tracking push is
event-driven on order actions rather than a standing subscription; ephemeral dev encryption key warns
when `GENIE_ENCRYPTION_KEY` is unset.
