# Twiggy Genie — Verdant Market Phase 05 Certification Report

- **Branch:** `feature/verdant-market`
- **Pre-Phase-05 commit:** `aa41f72f1c770e8c679b46972fb085b45950ab15`
- **Base `main` integrated:** `88f4e48` (`fix(web): portal mobile nav and Genie drawers to document.body`)
- **Production release preserved:** `v1.0.0` untouched; zero Render deployments triggered; zero merges into `main`.
- **Final Certification Verdict:** **`BLOCKED`** *(all frontend static, build, unit, image, responsive, performance, a11y baseline, and secret-scan gates **PASS**; live isolated backend + Gemini E2E verification could **not** execute because Docker Desktop daemon is stopped and no local PostgreSQL / Gemini `.env` exists in this sandboxed worktree).*

---

## 1. Environment Used

| Component | Status |
|---|---|
| OS / Shell | Windows, PowerShell 5.1 |
| Node / pnpm | Node `v26.5.1`, pnpm `10.34.10` |
| Next.js production build | Local `next build` + `next start` (`127.0.0.1:3155`) |
| Image optimization | Pillow (`PIL 12.3.0`, Lanczos resampling, WebP q78–80) |
| Browser verification | Playwright Chromium (`@playwright/test@1.66.1`) |
| Docker Desktop | Installed, daemon **stopped** (`pipe/dockerDesktopLinuxEngine` unavailable) |
| Local PostgreSQL / Gemini `.env` | Not configured in worktree (only `.env.example` present) |
| Historical live benchmark | Preserved unchanged (`evals/gemini-40-live.json`: `33/40 PASS`, 15 placed orders, 0 safety violations) |

---

## 2. Image Performance Optimization Results

Converted all 4 original editorial food JPEGs (illustrative AI-generated cuisine assets via Nano Banana, documented in `apps/web/public/images/ATTRIBUTION.md`) to WebP:

| Asset | Dimensions | Before (JPEG) | After (WebP) | Reduction | Loading Strategy |
|---|---|---|---|---|---|
| `hero-thali.webp` | `960×720` | `861 KB` | `107 KB` | **-88%** | `fetchPriority="high"`, `srcSet` |
| `hero-thali-640.webp` | `640×480` | — | `47 KB` | — | Mobile `srcSet` variant |
| `cuisine-north-indian.webp` | `960×540` | `823 KB` | `72 KB` | **-92%** | `loading="lazy"` on discovery, `high` on menu hero |
| `cuisine-south-indian.webp` | `960×540` | `773 KB` | `59 KB` | **-93%** | `loading="lazy"` on discovery, `high` on menu hero |
| `cuisine-biryani.webp` | `960×540` | `851 KB` | `80 KB` | **-91%** | `loading="lazy"` on discovery, `high` on menu hero |
| **Total primary assets** | — | **`3,309 KB`** | **`319 KB`** | **-91%** | Originals removed |

Every consumer-facing image remains clearly labeled as **illustrative cuisine imagery**, not verified photography of specific restaurant dishes.

---

## 3. Separated Test Results

### A. Static, Build & Unit Regression Gates (REAL)
| Command | Result | Notes |
|---|---|---|
| `pnpm lint` (`eslint . --max-warnings=0`) | **PASS** | `0` errors, `0` warnings |
| `pnpm --filter @tg/web typecheck` | **PASS** | Clean TypeScript compile |
| `pnpm --filter @tg/web build` | **PASS** | Compiled in `1.97s`; 11/11 routes; First Load JS `109–116 kB` |
| `pnpm test:domain` | **PASS** | `21/21` domain tests passed |
| Secret scan (`git diff main..HEAD`) | **PASS** | `0` matches for API key, private key, or DB URI patterns |
| Backend/MCP/Eval scope check | **PASS** | Zero changes outside `apps/web/` and `DESIGN.md` |

### B. Frontend Responsive, Performance & Accessibility Audit (MOCKED API)
> API responses were mocked strictly to measure frontend layout, WebP loading, performance, and accessibility in isolation. **Not** live backend ordering evidence.

| Gate | Result | Measured Evidence |
|---|---|---|
| 14-width responsive overflow (`320, 360, 375, 390, 430, 600, 768, 820, 860, 1024, 1280, 1440, 1920, 2560px`) | **PASS** | **56/56** (`/` , `/genie`, `/restaurants`, `/cart`) — zero overflow |
| Long-text stress (`320px` on `/restaurants`) | **PASS** | `scrollWidth: 320 === innerWidth: 320` |
| WebP image integrity | **PASS** | All `<img>` loaded `complete: true`, `naturalWidth > 0`, non-empty `alt` |
| WCAG 2.2 AA baseline checks (`/`, `/genie`, `/restaurants`, `/cart`) | **PASS** | Single `<h1>`, `html[lang]`, `.skip-link`, accessible names on all visible buttons/links |
| Mobile drawer Escape focus restoration | **PASS** | Focus returns to `Open navigation menu` trigger |
| Desktop `1440×900` perf (local prod build) | Measured | TTFB `3 ms`, FCP `172 ms`, LCP `172 ms`, CLS `0.0553`, JS `158 KB` |
| Mobile `390×844` perf (local prod build) | Measured | TTFB `8 ms`, FCP `88 ms`, LCP `88 ms`, CLS `0.0265`, JS `150 KB` |

*Note:* Localhost metrics isolate frontend rendering performance and do not include Render cold-start latency or live Gemini streaming latency.

### C. Real Backend / Live LLM / MCP E2E Gates (NOT EXECUTED)
| Gate | Status | Reason |
|---|---|---|
| `pnpm test` (full integration suite requiring DB) | **BLOCKED** | Docker Desktop daemon stopped; no local PostgreSQL |
| `pnpm test:mcp` (live DB-backed MCP suite) | **BLOCKED** | Requires running PostgreSQL / API |
| `pnpm test:e2e` (live full-stack Playwright ordering) | **BLOCKED** | Requires running API + PostgreSQL + Gemini |
| Live Gemini streaming, consent, SSE tracking, cancellation | **BLOCKED** | Outbound network disabled in sandbox & no local `.env` |

---

## 4. Observed Defects & Limitations

1. **Hydration warning `#418` (Low severity, to investigate before merge):** One `Minified React error #418` pageerror appeared during the mocked 56-pass audit (likely triggered by `toLocaleTimeString("en-IN")` or client/SSR mismatch in mocked dynamic timestamps). Confirm in `next dev` before merging to `main`.
2. **Automated `axe-core` / Lighthouse CLI not installed locally:** Used equivalent Playwright DOM/a11y checks and `PerformanceObserver` timing APIs. Running full `axe-core` and Lighthouse CLI against a live staging deploy is recommended prior to formal WCAG claims.
3. **Live backend E2E verification pending** (primary reason for `BLOCKED` verdict).

---

## 5. Production Rollback Plan

Since `feature/verdant-market` is completely isolated from `main` and `v1.0.0`:
- **Pre-merge:** Simply discard or hold the branch; production stays on `v1.0.0` (`88f4e48`).
- **Post-merge (if ever needed):** `git revert -m 1 <merge-commit>` on `main` and redeploy Render web service (`apps/web`). Zero database migrations, API schema changes, or MCP changes are included in this branch.

---

## 6. Actions Required to Unblock Merge (`READY_FOR_MERGE`)

1. Start **Docker Desktop** locally (or provide an authorized isolated staging API/DB URL).
2. Run against the real isolated stack:
   - `pnpm test`
   - `pnpm test:mcp`
   - `pnpm test:e2e` (including `tests/e2e/mobile-nav.spec.ts` and full register → profile → filter → add → Gemini stream → preview → confirm → track → cancel → logout).
3. Reproduce and resolve the single `React error #418` hydration warning in `next dev`.
4. Approve PR merge from `feature/verdant-market` into `main` and Render deployment.
