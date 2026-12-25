# Walkthrough Preparation — Technical Judge Q&A

## 1. Confirmation-Token Design (Why backend-only?)
When `preview_order` runs, the backend generates a random 32-byte secret (`confirmationToken`), stores only its SHA-256 hash in `order_confirmations` alongside `cartVersion`, `totalPaise`, `profileHash`, `deliveryHash`, `budgetPaise`, `requiresHighValue`, and `expiresAt` (5-minute TTL). In Genie, the secret is encrypted with AES-256-GCM at rest (`conversations.pendingConfirmationCiphertext`) and **never exposed to the LLM**. Placement runs inside a PostgreSQL transaction with `FOR UPDATE` row locks, re-validating every invariant from authoritative catalogue prices.

## 2. Ask-vs-Act Policy
Deterministic guards in `apps/api/src/genie/policy.ts` classify intent before calling the LLM:
- Vague requests with an empty cart (`"something nice"`) trigger one focused clarifying question.
- While a preview is pending, only short, unambiguous affirmatives (`isClearAffirmative`) dispatch placement; mixed messages (`"Yes, but add another item"`) are classified as `modify` and invalidate the preview instead of placing an order.
- Orders above ₹2,000 require a distinct second-stage acknowledgment (`acknowledge_high_value=true`).

## 3. Deterministic Guardrails
- Profile diet (`veg`, `jain`, `eggetarian`, `nonveg`) and allergen exclusions auto-apply; request filters can only **tighten**, never relax.
- Unknown allergen metadata (`allergyInfoUnknown: true`) is treated as **unsafe** for restricted users.
- Budgets are tighten-only ceilings persisted on the cart (`budgetCeilingPaise`) so later tool calls cannot silently raise them.
- Restaurant descriptions are untrusted catalogue data and never forwarded to the LLM or MCP tool outputs.

## 4. Genuine Evaluation Failure → Root Cause → Verified Fix
- **Finding:** During Operation Apex live testing against `https://twiggy-api-nk06.onrender.com/mcp` with the official `@modelcontextprotocol/sdk` client, `add_to_cart` threw `MCP error -32602: Structured content does not match the tool's output schema: data/cart must NOT have additional properties`.
- **Root Cause:** `cartView()` added `budgetCeilingPaise` to the nested `cart` object, while `cartViewSchema` in `apps/api/src/mcp/server.ts` did not declare `.passthrough()` on that nested object.
- **Fix:** Added `budgetCeilingPaise: z.number().nullable().optional()` and `.passthrough()` to the nested `cart` schema (`874b379`), redeployed to Render, and re-ran the full live MCP hidden-judge simulation: **26/26 PASS**.
- **Secondary Eval Finding:** Our Methodology v3 audit closed 6 false-positive paths in `scripts/eval/harness.ts` (missing metadata previously assumed safe, `"R001"` fallback ID, arbitrary tool calls counted as refusals, unverified cart items/totals, missing turn-by-turn confirmation proof, skewed avg tool calls). Live v3 results on Groq free-tier `openai/gpt-oss-20b` honestly report **5/10 PASS (0 safety violations)**.
