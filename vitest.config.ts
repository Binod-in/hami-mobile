import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    setupFiles: ["./tests/helpers/setup-env.ts"],
    testTimeout: 30_000,
  },
});
