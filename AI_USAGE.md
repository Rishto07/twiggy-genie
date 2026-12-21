# AI usage disclosure

Phase 01 of Twiggy Genie was implemented with AI coding assistance under human direction.
This file records that honestly. **No human review is claimed where none has happened.**

## Tool / model

- Muse Ember 1.1 Free, via the OpenCode desktop harness — used on 2026-12-21 for this session.
- Local tooling executed by the agent: Node/pnpm, Docker Compose (PostgreSQL 16), Drizzle Kit, Vitest,
  ESLint, TypeScript, Next.js build, `gh` CLI (auth check only; no repository was published by the agent).

## Tasks performed with AI assistance

| Task | Generated implementation | Human verification still required |
|---|---|---|
| Workspace inspection & dataset profiling | Counts/distributions, injection-template identification (R007…R118), discrepancy notes (`docs/DATASET.md`) | Confirm the injection list against the raw files yourself before quoting it in a walkthrough |
| Monorepo scaffold (pnpm workspaces, packages) | `package.json`, tsconfigs, `docker-compose.yml`, `.gitignore`, CI workflow | Review dependency versions in `pnpm-lock.yaml` |
| Database schema & migrations | Drizzle schema (users/profiles/allergens/addresses/tokens/catalogue/cart/order/conversation tables), generated migration `0000_…` | Read the migration SQL; confirm constraints match intent |
| Ingestion engine | `packages/database/src/ingest.ts`, `scripts/ingest`, verified runs (120/120, 3,000/3,000, idempotent re-run) | Re-run locally after downloading the dataset; check `data/ingestion-report.json` |
| Deterministic domain | Diet/allergen/budget/ownership/availability rules in `packages/domain` + unit tests | Challenge the allergen-unknown policy and quantity caps |
| API (Fastify) | Auth (Argon2id, hashed expiring/revocable tokens), profile, addresses, health, `POST /api/eval/token` | Security-review auth/rate-limit choices; confirm token TTLs for judge sessions |
| Web (Next.js) | Register/login/profile pages, warm-cream/tangerine styling, loading/error states | Visual QA on a phone + keyboard-only pass |
| Tests | 34 tests (13 domain unit + 21 API/integration vs real `twiggy_test` DB), all reported passing from actual runs | Re-run `pnpm test` locally; add Playwright e2e in later phases |
| Docs | `README.md`, `ARCHITECTURE.md`, `docs/DATASET.md`, this file | Must be read/corrected by the human author; statements about "verified" refer to the agent's executed commands in this session |

## Known limitations of the AI-generated implementation

- `pnpm build` (all-in-one) was observed to terminate silently once on this machine; building packages+API and web
  separately succeeded. Treat the combined script cautiously and verify in CI.
- Web stores the bearer token in `localStorage` — flagged in `README.md`/`ARCHITECTURE.md` as demo-grade.
- CORS is permissive for local judging convenience.
- Eval-token allergen validation accepts plausible allergen names beyond the dataset's seven (normalised);
  truly exotic names are normalised rather than rejected. Revisit if judges expect a closed allergen list.
- No Playwright e2e yet; no load/performance testing was performed.
- The agent did **not** create the GitHub repository or push code (see Phase 01 report for the manual commands).

## What was actually executed (not merely written)

`pnpm install` · Docker PostgreSQL up · migrations on `twiggy` + `twiggy_test` · dataset ingestion ×2 (idempotent)
· `pnpm test` (Vitest, real DB) · `pnpm lint` · `pnpm typecheck` · API `tsc` build · Next.js production build ·
live API smoke test (health + eval token + `/api/auth/me`) · web smoke test (HTTP 200).
