import path from "node:path";
import { defineConfig } from "vitest/config";
import { testDatabaseUrl } from "./tests/integration/database-url.ts";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // The real package throws outside a React Server Components bundle.
      "server-only": path.resolve(import.meta.dirname, "tests/support/empty.ts"),
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          globalSetup: ["tests/integration/global-setup.ts"],
          fileParallelism: false,
          env: {
            DATABASE_URL: testDatabaseUrl,
            APP_SECRET: "integration-test-secret-at-least-32-chars",
            APP_URL: "https://mawid.example",
            MAIL_FROM: "bookings@mawid.example",
            LOG_LEVEL: "warn",
          },
          testTimeout: 20_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
