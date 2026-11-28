import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// La CLI no carga .env sola
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // ?? "" permite generar el cliente sin .env
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
