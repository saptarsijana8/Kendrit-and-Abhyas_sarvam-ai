import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/**
 * Live API tests: real Sarvam calls, real money. Run only on purpose:
 *   SARVAM_API_KEY=... npm run test:live
 * They are NOT part of `npm test` and never run during a build.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/live/**/*.test.ts"],
    testTimeout: 180_000,
    fileParallelism: false,
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/server-only-stub.ts", import.meta.url)),
    },
  },
});
