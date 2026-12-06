import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    env: {
      NODE_ENV: "test",
      PGLITE_DIR: "memory://",
      LOG_LEVEL: "silent",
    },
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
