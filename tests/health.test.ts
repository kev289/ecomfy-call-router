import { afterAll, expect, test } from "vitest";
import { prisma } from "@/lib/prisma";
import { checkDatabase } from "@/services/health";

afterAll(() => prisma.$disconnect());

test("la base de datos responde", async () => {
  await expect(checkDatabase()).resolves.toBe(true);
});
