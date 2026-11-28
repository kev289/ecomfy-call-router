import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  // los archivos comparten la base: se ejecutan uno por uno
  test: { include: ["tests/**/*.test.ts"], fileParallelism: false },
});
