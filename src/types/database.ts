import type { Prisma } from "@/lib/generated/client";

// cliente de Prisma dentro de una transacción
export type Tx = Prisma.TransactionClient;

export type LockedOffer = { id: string; callId: string; agentId: string };
