# Deployment — Twiggy Genie (Project Olympus)

> ## ⚠️ REQUIRES HUMAN ACTION
> Every step in this document that touches a cloud account, a domain, or a
> production database is **human-owned**. This repository is deploy-ready and
> pushed to GitHub; **no deployment was performed or verified from the build
> environment**, and no deployment claim is made anywhere in this release.
> Sandbox egress cannot reach production URLs, so post-deploy verification
> below must be run by a human (or CI with network access).

## Status summary

| Item | Status |
|------|--------|
| Repository pushed to `github.com/Rishto07/twiggy-genie` | DONE (code only) |
| Local/CI verification (`pnpm test`, `lint`, `typecheck`, builds) | DONE — measured in Release Report |
| Production deploy (Render Blueprint or any Docker host) | **REQUIRES HUMAN ACTION** |
| Production health / MCP / eval-token verification | **REQUIRES HUMAN ACTION** |
| Live-LLM behaviour in production | **BLOCKED** — no provider key supplied for this release |

## Recommended architecture (free-tier friendly)

```mermaid
flowchart LR
  U[Judge browser] --> W[Next.js web<br/>Dockerfile.web]
  J[Judge MCP client / Inspector] -->|HTTPS bearer| M[Fastify API + /mcp<br/>Dockerfile.api]
  W -->|HTTPS, cookies + CORS| M
  M --> P[(Managed PostgreSQL)]
```

- One API service (Fastify: REST + `/mcp` + Genie) and one web service, both Docker.
- One managed PostgreSQL database. `render.yaml` is a ready Blueprint.
- **Keep hosting free-tier** unless you explicitly authorize spending. Free
  tiers sleep when idle — the API should stay warm for judge MCP calls, so
  verify current limits/pricing before choosing a plan. No paid plan is
  enabled or authorized by this release.

## Exact steps (human)

1. Push the repository (done — branch `arena/69c1f5ab-twiggy-genie`).
2. Render dashboard → **New → Blueprint** → select `Rishto07/twiggy-genie` → it reads `render.yaml`.
3. Set the secrets in the dashboard (never in git, never in chat):
   ```
   DATABASE_URL        (auto from the database)
   LLM_PROVIDER=groq  LLM_MODEL=openai/gpt-oss-20b  LLM_BASE_URL=https://api.groq.com/openai/v1  LLM_API_KEY=...   # optional; app works without it (LLM_NOT_CONFIGURED)
   GENIE_ENCRYPTION_KEY  (generated; persistent 32-byte base64/hex)
   CORS_ORIGINS=https://<web-service>.onrender.com
   MCP_BASE_URL=https://<api-service>.onrender.com
   COOKIE_SECURE=true   HOST=0.0.0.0   PORT=4000
   LOG_LEVEL=warn
   NEXT_PUBLIC_API_URL=https://<api-service>.onrender.com   (web service)
   ```
4. First boot runs an **idempotent in-process bootstrap** (no privileged HTTP
   endpoint exists): Drizzle migrations, then dataset ingestion if the dataset
   is absent — from `DATA_DIR` (mounted/local) or the official zip URL. Set
   `BOOTSTRAP_DB=off` only if you manage schema yourself. **Dataset files are
   not redistributed by this repo**; ingestion downloads/reads them at deploy time.
5. Verify (human/CI — see commands below).

## Health check contract — four distinguishable states

`GET /api/health` separates process-alive from DB-reachable from DB-initialized
from app-ready. Never accept a bare TCP/200 as "healthy":

| State | HTTP | Body |
|-------|------|------|
| Process alive, DB unreachable | 503 | `{"status":"degraded","db":"down","initialized":false,"ready":false,"timestamp":...}` |
| DB reachable, dataset missing | 503 | `{"status":"initializing","db":"up","initialized":false,"ready":false,"restaurants":0,"dishes":0,"timestamp":...}` |
| App ready | 200 | `{"status":"ok","db":"up","initialized":true,"ready":true,"restaurants":<N>,"dishes":<M>,"timestamp":...}` |
| Process not responding | — | connection failure (distinct from all of the above) |

Expected after successful ingestion: `restaurants: 120`, `dishes: 3000`
(original dataset ids `R001–R120` / `D0001–D3000`).

## Post-deploy verification (REQUIRES HUMAN ACTION)

Run from a machine with internet access to the deployment:

```bash
# 1. Health: must be 200 with restaurants=120, dishes=3000
curl -sS https://<api>.onrender.com/api/health

# 2. Eval token contract (judge-facing, must stay exact):
curl -sS -X POST https://<api>.onrender.com/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Pune","budget":500}'
# → exactly {"token":"..."}

# 3. MCP surface: tools/list must return the 8 official tool names
npx @modelcontextprotocol/inspector --cli https://<api>.onrender.com/mcp \
  --transport http --method tools/list \
  --header "Authorization: Bearer <token>"
# → search_restaurants, get_menu, add_to_cart, view_cart, preview_order,
#   place_order, track_order, cancel_order

# 4. Web: https://<web>.onrender.com renders (homepage claims must match reality)
```

Optional live-LLM smoke (only if you choose to configure `LLM_API_KEY`): one
Genie conversation end-to-end. Without a key the app is fully functional
deterministically and reports `LLM_NOT_CONFIGURED` honestly — **never fake
replies**. Live metrics stay BLOCKED in the Release Report until such a run is
recorded.

## Production configuration notes

- `COOKIE_SECURE=true` in production (cookies are already `HttpOnly` + `SameSite=Lax`; mutations require the `X-TG-Request` header).
- `CORS_ORIGINS` must be the exact web origin; MCP/bearer clients are unaffected.
- Keep `GENIE_ENCRYPTION_KEY` stable: pending confirmations are AES-256-GCM encrypted at rest (5-minute TTL).
- The order simulator is timestamp-derived from the database, so restarts are safe.
- Rate limits are in-memory (per-process); fine for single-instance free tiers.
- **No public privileged bootstrap endpoint** exists; bootstrap runs inside the API process only.
- Database credentials never appear in this repository (`.env` is local-only and git-ignored).

## Alternative: Fly.io / Railway / VPS

Any Docker host works: build `Dockerfile.api` and `Dockerfile.web`, provide the
env vars above, and a managed Postgres. The API must listen on `HOST=0.0.0.0`
behind HTTPS termination.

## Sub-optimal fallback if no hosting is available

Judges can run the stack locally with Docker Compose (`pnpm db:up`,
migrations, ingestion, `pnpm dev`); that is documented in README, but it is
**not** a public deployment and is not presented as one.
