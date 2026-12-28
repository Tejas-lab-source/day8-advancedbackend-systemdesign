import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // The failure tests start real processes and wait for real traffic lights.
    testTimeout: 90_000,
    hookTimeout: 30_000,
  },
});
