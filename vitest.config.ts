import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@tg/contracts": path.resolve(__dirname, "packages/contracts/src/index.ts"),
      "@tg/domain": path.resolve(__dirname, "packages/domain/src/index.ts"),
      "@tg/config": path.resolve(__dirname, "packages/config/src/index.ts"),
      "@tg/database": path.resolve(__dirname, "packages/database/src/index.ts"),
    },
  },
  test: {
    include: ["packages/**/*.test.ts", "apps/api/tests/**/*.test.ts", "tests/**/*.test.ts"],
    testTimeout: 30000,
    hookTimeout: 60000,
    fileParallelism: false,
  },
});
