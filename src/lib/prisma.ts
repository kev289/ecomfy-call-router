import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client";

// globalThis sobrevive a las recargas en desarrollo
const globalForDb = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForDb.prisma ??
  new PrismaClient({
    // Prisma 7 se conecta mediante un adaptador del driver
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });

// Evita abrir un pool nuevo en cada recarga
if (process.env.NODE_ENV !== "production") globalForDb.prisma = prisma;
