# Changelog

All notable changes to Twiggy Genie are documented here.

## [1.1.0] — 2026-12-25 — Verdant Market Edition

### Added
- **Verdant Market Design System (`DESIGN.md`, `globals.css`):** Complete visual evolution to Deep Botanical Green (`#133827`), Fresh Porcelain (`#FAF9F5`), Warm Sage (`#E6EFE9`), and focused Mango Yellow (`#F2B705`) CTA accents paired with editorial serif / humanist sans + Devanagari fallbacks.
- **Original Editorial WebP Cuisine Imagery (`apps/web/public/images/`):** Locally generated, licensed-clean illustrative Indian food assets (`hero-thali.webp`, `hero-thali-640.webp`, `cuisine-north-indian.webp`, `cuisine-south-indian.webp`, `cuisine-biryani.webp`) optimized **-91%** (`3,309 KB` → `319 KB`) with full attribution and honesty disclosure in `ATTRIBUTION.md`.
- **Consumer Commerce Transformation across all 10 routes:**
  - Homepage with real food photography, active safety strip, dominant natural-language composer, and compact collapsible MCP developer/judge disclosure.
  - Discovery marketplace (`/restaurants`) with editorial cuisine banner cards, quick filter chips, active safety bar, and 1-click `+ Add`.
  - Menu pages (`/restaurants/[id]`) with editorial hero, category/diet chips, explicit allergen badges, and persistent bottom cart dock.
  - Two-column desktop checkout (`/cart`) with sticky summary and explicit comparison between effective order ceiling and profile default budget.
  - Unified orders, simulated tracking timeline, auth, and profile styling plus mobile-native 4-destination `MobileTabBar`.
- **Certification Report:** `docs/design/VERDANT_MARKET_CERTIFICATION.md` documenting local real-stack verification (`pnpm test` 191/191, `pnpm test:mcp` 40/40, `pnpm test:e2e` 8/8) and live production acceptance testing.

### Fixed
- **Production Static Asset Copy (`76ed0c7`):** Added `COPY --from=build /app/apps/web/public ./apps/web/public` to `Dockerfile.web` so optimized WebP cuisine imagery serves with `200 OK` on Render.
- **Phase 01 UX Defects:** Eliminated duplicate `READY` badge on Genie desktop, switched Genie composer to an unclipped wrapping `<textarea>`, added active safety profile strip, aligned mobile/tablet portal overlays on `PortalOverlay.tsx` (`88f4e48`), and kept checkout actions reachable inside the viewport.
- **Preserved Historical Benchmark:** Official Gemini benchmark (`evals/gemini-40-live.json`: **33/40 PASS (82.5%) · 15 placed orders · 0 safety violations**) was **not** re-run and remains preserved unchanged from `v1.0.0`.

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
