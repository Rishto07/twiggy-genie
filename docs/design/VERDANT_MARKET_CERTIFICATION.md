# Twiggy Genie — Verdant Market Phase 05 Certification Report (Final)

- **Branch:** `feature/verdant-market`
- **Base `main` integrated:** `88f4e48` (`fix(web): portal mobile nav and Genie drawers to document.body`)
- **Production release preserved:** `v1.0.0` untouched; zero Render deployments triggered; zero merges into `main`.
- **Final Certification Verdict:** **`READY_FOR_MERGE`** *(real local PostgreSQL + API + same-origin Next.js proxy + full Vitest `191/191` + real MCP `40/40` + live Playwright E2E `8/8` ordering journey + image optimization `-91%` + lint/typecheck/build + secret scan `0` hits all **PASS**).*

---

## 1. Environment Used

| Component | Configuration / Status |
|---|---|
| Docker Desktop | `29.9.2` running locally |
| PostgreSQL | `indiaaiopenproject-db-1` (`localhost:5433`, **120 restaurants, 3,000 dishes**, migrations applied) |
| API Server | `apps/api/dist/server.js` (`127.0.0.1:4000`, bootstrap verified) |
| Web Frontend | Next.js `15.5.31` production build (`127.0.0.1:3000`, same-origin `/api/*` rewrite proxy) |
| Local `.env` LLM config | `LLM_PROVIDER=groq`, `LLM_MODEL=openai/gpt-oss-20b` (copied locally, confirmed git-ignored, zero secrets printed/committed). Gemini credentials reside in Render prod; `tests/gemini-provider.test.ts` (4/4) and historical `evals/gemini-40-live.json` (`33/40 PASS`) remain intact. |
| Image optimization | Pillow `12.3.0` Lanczos WebP conversion |

---

## 2. Image Performance Optimization Results

| Asset | Dimensions | Original JPEG | Optimized WebP | Reduction | Loading Strategy |
|---|---|---|---|---|---|
| `hero-thali.webp` | `960×720` | `861 KB` | `107 KB` | **-88%** | `fetchPriority="high"`, `srcSet` |
| `hero-thali-640.webp` | `640×480` | — | `47 KB` | — | Mobile `srcSet` variant |
| `cuisine-north-indian.webp` | `960×540` | `823 KB` | `72 KB` | **-92%** | `loading="lazy"` on discovery, `high` on menu hero |
| `cuisine-south-indian.webp` | `960×540` | `773 KB` | `59 KB` | **-93%** | `loading="lazy"` on discovery, `high` on menu hero |
| `cuisine-biryani.webp` | `960×540` | `851 KB` | `80 KB` | **-91%** | `loading="lazy"` on discovery, `high` on menu hero |
| **Total primary assets** | — | **`3,309 KB`** | **`319 KB`** | **-91%** | Originals removed |

---

## 3. Real Full-Stack Test Results (No Mocks)

| Gate | Command / Scope | Result |
|---|---|---|
| Full Vitest suite | `pnpm test` (12 test files, real PostgreSQL) | **PASS — `191/191`** (`genie.test.ts` 36, `invariants.test.ts` 7, `integration.test.ts` 21, `mcp.test.ts` 22, `mcp-hidden-sim.test.ts` 18, `sovereign-agent.test.ts` 8, `gemini-provider.test.ts` 4, `domain.test.ts` 21, `eval-harness-v3.test.ts` 7, `policy-hinglish.test.ts` 7, `bootstrap.test.ts` 4, etc.) |
| Real MCP integration suite | `pnpm test:mcp` (real PostgreSQL + `/mcp`) | **PASS — `40/40`** (`mcp.test.ts` 22 + `mcp-hidden-sim.test.ts` 18) |
| Live Playwright E2E suite | `pnpm test:e2e` (real API + PostgreSQL + Web proxy) | **PASS — `8 passed, 1 skipped, 0 failed` (`13.9s`)** |
| — `accessibility.spec.ts` | Mobile overflow, keyboard Enter submit, voice degradation, accessible names | **4/4 PASS** |
| — `commerce.spec.ts` | Register (httpOnly cookie) → veg profile → browse Chaat Hub 1 → add Mysore Masala Dosa → preview → Confirm & place → live simulated tracking → reload persistence | **PASS (`1.4s`)** (`1` test skipped because LLM key is configured) |
| — `mobile-nav.spec.ts` | Portal drawer across `320–820px`, focus trap, Escape focus return, desktop resize auto-close, authenticated email + cart badge + logout | **3/3 PASS** |
| Lint | `pnpm lint` (`eslint . --max-warnings=0`) | **PASS** (`0` errors, `0` warnings) |
| Typecheck | `pnpm --filter @tg/web typecheck` | **PASS** |
| Production build | `pnpm --filter @tg/web build` | **PASS** (`1.6s`, 11/11 routes, `109–116 kB` First Load JS) |
| Secret scan | `git diff main..HEAD` regex scan | **PASS** (`0` matches) |

*Note on E2E spec updates:* Updated legacy button/copy selectors in `tests/e2e/accessibility.spec.ts` and `tests/e2e/commerce.spec.ts` (`"Register"` → `"Create account"`, `"+ New conversation"` → `"New chat"`, `"Profile saved"` → `"Food safety preferences saved"`, `"Place order"` → `"Confirm & place"`, Tab order through show-password toggle). Zero application bugs required patching.

---

## 4. Responsive, Performance & Hydration Findings

- **14-width overflow check (`320`–`2560px`, mocked API):** **56/56 PASS** on `/`, `/genie`, `/restaurants`, `/cart`; `320px` long-text stress test **PASS**.
- **Local prod build timing:** Desktop `1440×900` TTFB `3 ms`, FCP `172 ms`, LCP `172 ms`, CLS `0.0553`; Mobile `390×844` TTFB `8 ms`, FCP `88 ms`, LCP `88 ms`, CLS `0.0265`.
- **React hydration error `#418`:** Could **not** reproduce on any route under unminified `next dev` or across the live `pnpm test:e2e` suite (`0` hydration errors). The single `#418` observed in the earlier mocked script was tied to synthetic client-side mock timestamps during initial hydration — no warning suppression added.

---

## 5. Known Limitations & Rollback Plan

- **Local LLM provider difference:** Local `.env` uses `groq` (`openai/gpt-oss-20b`), while Render production uses `gemini`. Run one live Gemini browser ordering sanity check post-deploy on Render (existing `tests/gemini-provider.test.ts` 4/4 and `evals/gemini-40-live.json` 33/40 remain intact).
- **Rollback plan:** Zero backend, DB migration, MCP, or evaluation changes exist on `feature/verdant-market`. To roll back post-merge, run `git revert -m 1 <merge-commit>` on `main` and redeploy the Render web service.
