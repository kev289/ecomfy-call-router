import { prisma } from "../lib/prisma";

export async function checkDatabase(): Promise<boolean> {
  await prisma.$queryRaw`SELECT 1`; // lanza error si no hay conexión
  return true;
}
