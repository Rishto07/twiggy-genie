# Changelog

All notable changes to Twiggy Genie are documented here.

## [1.0.0] — 2026-12-25

### Added
- **Infinity Design System (`0d87ca9`):** Warm ivory/charcoal/burnt-saffron UI transformation across all 10 routes with mobile-first drawers, bottom sheets, `ConstraintProof` component, error boundaries, and WCAG 2.2 AA focus/contrast polish (72/72 responsive checks across 9 viewports).
- **Production DB Bootstrap (`f208dd9`):** Idempotent, PostgreSQL advisory-locked startup migrations and automatic official dataset ingestion (`120` restaurants / `3,000` dishes) before `app.listen()`.
- **Operation Sovereign (`7df4dd6`):** Model-agnostic Intent Compiler (`compiler.ts`), deterministic constrained candidate planner (`planner.ts`), and structured `TerminalOutcome` task-completion verifier.
- **Methodology v3 Evaluation Harness (`874b379`, `344462a`):** Closed false-positive paths (missing/unknown metadata fails, removed `"R001"` fallback, cart validation, turn-by-turn confirmation proof, Hindi/Devanagari & structured refusal checks, consecutive-failure circuit breaker).
- **Full Live Gemini Benchmark (`5dac986`):** `evals/gemini-40-live.json` — **40/40 executed · 33/40 PASS (82.5%) · 15 placed orders · 0 safety violations · 0 errors**.

### Fixed
- **P0 MCP Output Schema (`874b379`):** Added `budgetCeilingPaise` + `.passthrough()` to `cartViewSchema` nested `cart` object, resolving `-32602` in strict `@modelcontextprotocol/sdk` clients (**26/26 live checks PASS**).
- **First-Party Same-Origin Browser Auth (`ae1fe7b`):** Enforced relative `/api/*` URLs in `apps/web/src/lib/api.ts` backed by Next.js rewrites (`14/14` live browser E2E checks PASS, `localStorage.length === 0`).
- **Postfix Allergen Parsing (`7df4dd6`):** Fixed `extractRequestAllergens` to match `"gluten free"` / `"dairy-free"` / `"peanut free"`.
- **SSE Transcript Assembly (`7df4dd6`, `4e36599`):** Fixed `.join(" ")` → `.join("")`, emitted fallback `assistant_text_delta`, and handled Unicode curly apostrophes in refusal checks.
- **Gemini Multi-Step Tool Calling (`699b510`):** Preserved and replayed streamed `tool_calls[].extra_content` (`extra_content.google.thought_signature`), fixing HTTP `400` on sequential tool calls (verified live in 26 s end-to-end browser order).
