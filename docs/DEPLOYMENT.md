# Deployment

Status in this environment: **BLOCKED** — no hosting CLI or cloud credentials are available here
(checked: vercel, flyctl, railway, render, netlify, wrangler, aws, gcloud, az, heroku, supabase, neonctl;
no VERCEL_TOKEN / FLY_API_TOKEN / RAILWAY_TOKEN / AWS keys / etc. exist). Nothing was purchased and no
billing was enabled. The repository is deploy-ready; the exact steps below are for a human with accounts.

## Recommended architecture (cost-effective)

Render (or any Docker host) with three components:

```mermaid
flowchart LR
  U[Judge browser] --> W[Next.js web<br/>Dockerfile.web]
  J[Judge MCP client / Inspector] -->|HTTPS bearer| M[Fastify API + /mcp<br/>Dockerfile.api]
  W -->|HTTPS, cookies + CORS| M
  M --> P[(Managed PostgreSQL)]
```

- One API service (Fastify: REST + `/mcp` + Genie) and one web service, both Docker.
- One managed PostgreSQL database.
- `render.yaml` is a ready Blueprint; free tiers sleep when idle (the API should stay warm for judge
  MCP calls), so verify current limits/pricing before choosing a plan. No paid plan is enabled here.

## Exact steps

1. Push the repository (done).
2. Render dashboard → **New → Blueprint** → select `Rishto07/twiggy-genie` → it reads `render.yaml`.
3. Set the secrets in the dashboard (never in git):
   ```
   DATABASE_URL        (auto from the database)
   LLM_PROVIDER=groq  LLM_MODEL=openai/gpt-oss-20b  LLM_BASE_URL=https://api.groq.com/openai/v1  LLM_API_KEY=...
   GENIE_ENCRYPTION_KEY  (generated; persistent 32-byte base64/hex)
   CORS_ORIGINS=https://<web-service>.onrender.com
   MCP_BASE_URL=https://<api-service>.onrender.com
   COOKIE_SECURE=true   HOST=0.0.0.0   PORT=4000
   NEXT_PUBLIC_API_URL=https://<api-service>.onrender.com   (web service)
   ```
4. After the first deploy, run migrations and ingestion once (Render Shell or locally against the DB):
   ```bash
   DATABASE_URL=... pnpm db:migrate
   DATABASE_URL=... DATA_DIR=data/raw/extracted/twiggy_genie_v1 pnpm db:ingest
   ```
   (Downloading the official dataset is required; it is not redistributed.)
5. Verify:
   ```bash
   curl https://<api>.onrender.com/api/health
   curl -X POST https://<api>.onrender.com/api/eval/token -H 'Content-Type: application/json' \
     -d '{"diet":"veg","allergens":["peanuts"],"city":"Pune","budget":500}'
   npx @modelcontextprotocol/inspector --cli https://<api>.onrender.com/mcp --transport http \
     --method tools/list --header "Authorization: Bearer <token>"
   ```
6. Judging URLs: web `https://<web>.onrender.com`, MCP `https://<api>.onrender.com/mcp`.

## Alternative: Fly.io / Railway / VPS

Any Docker host works: build `Dockerfile.api` and `Dockerfile.web`, provide the env vars above, and a
managed Postgres. The API must listen on `HOST=0.0.0.0` behind HTTPS termination.

## Production configuration notes

- **Same-origin API proxy (recommended):** Set `API_INTERNAL_URL=https://<api-service>.onrender.com` on `twiggy-web` and leave `NEXT_PUBLIC_API_URL` unset. Next.js rewrites `/api/:path*` → `${API_INTERNAL_URL}/api/:path*`, making `tg_session` a first-party cookie that works even when third-party cookies are blocked (Incognito, Safari ITP, Firefox ETP). The public `https://<api-service>.onrender.com/mcp` bearer-token endpoint remains directly accessible.
- `COOKIE_SECURE=true` in production. For direct cross-site calls without the proxy (`twiggy-web.onrender.com` → `twiggy-api-nk06.onrender.com`), `apps/api/src/auth-context.ts` defaults to `SameSite=None; Secure` when `COOKIE_SECURE=true` or `NODE_ENV=production` (override with `COOKIE_SAMESITE=Lax` when using the same-origin proxy). Mutations continue to require the `X-TG-Request: 1` CSRF header.
- `CORS_ORIGINS` must be the exact web origin; MCP/bearer clients are unaffected.
- `MCP_BASE_URL` should be set to the public API HTTPS origin (fallback now honors `x-forwarded-proto`).
- Keep `GENIE_ENCRYPTION_KEY` stable: pending confirmations are AES-256-GCM encrypted at rest (5-minute TTL).
- The order simulator is timestamp-derived from the database, so restarts are safe.

## Sub-optimal fallback if no hosting is available

Judges can run the stack locally with Docker Compose (`pnpm db:up`, migrations, ingestion, `pnpm dev`);
that is documented in README, but it is **not** a public deployment and is not presented as one.
