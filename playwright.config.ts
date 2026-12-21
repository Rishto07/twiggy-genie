import { defineConfig } from "@playwright/test";

// Prereqs: API running (DATABASE_URL set) and web built+started, or set
// PLAYWRIGHT_BASE_URL / API_BASE_URL to already-running servers:
//   pnpm build && pnpm --filter @tg/api exec node dist/server.js (in another shell)
//   pnpm --filter @tg/web exec next start -p 3000
//   pnpm test:e2e
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  workers: 1,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000",
  },
});
