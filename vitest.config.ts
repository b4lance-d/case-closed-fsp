import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["site-ssdev/src/**/*.test.ts", "server/test/**/*.test.ts"],
    testTimeout: 20_000,
  },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "site-ssdev/src") },
  },
});
