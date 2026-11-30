import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";

if (existsSync(".env")) process.loadEnvFile(".env");

const testDatabase = new URL(process.env.DATABASE_URL ?? "");
testDatabase.pathname = `${testDatabase.pathname}_test`;
process.env.DATABASE_URL = testDatabase.toString();

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve("src") },
  },
  // los archivos comparten la base: se ejecutan uno por uno
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: "tests/helpers/migrate.ts",
    fileParallelism: false,
  },
});
