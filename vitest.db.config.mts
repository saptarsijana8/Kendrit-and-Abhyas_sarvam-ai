import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/**
 * Database tests: apply the real migrations to PostgreSQL and exercise RLS.
 * `npm run test:db` starts an embedded PostgreSQL (needs pgserver in CPython 3.9–3.12)
 * unless DATABASE_URL points at a database you control.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/db/**/*.test.ts"],
    globalSetup: ["tests/db/global-setup.ts"],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    pool: "forks",
    minWorkers: 1,
    maxWorkers: 1,
    fileParallelism: false,
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/server-only-stub.ts", import.meta.url)),
    },
  },
});
