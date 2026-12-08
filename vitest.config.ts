import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config";

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      include: ["tests/**/*.test.ts"],
      environment: "node",
      env: {
        NODE_ENV: "test",
        PGLITE_DIR: "memory://",
        LOG_LEVEL: "silent",
        OPENAI_API_KEY: "",
        AUTH_TEST_BYPASS: "1",
        MCP_TOKEN_KEY: "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
      },
      testTimeout: 20_000,
      hookTimeout: 20_000,
    },
  }),
);
