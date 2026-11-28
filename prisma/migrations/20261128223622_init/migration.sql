-- CreateEnum
CREATE TYPE "CallStatus" AS ENUM ('RECEIVED', 'QUEUED', 'RINGING', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'NO_ANSWER', 'ABANDONED');

-- CreateEnum
CREATE TYPE "OfferStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "AgentWorkState" AS ENUM ('IDLE', 'PAUSED', 'CONNECTING', 'ON_CALL', 'WRAP_UP');

-- CreateTable
CREATE TABLE "Agent" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "workState" "AgentWorkState" NOT NULL DEFAULT 'IDLE',
    "wrapUpEndsAt" TIMESTAMPTZ(3),
    "campaings" TEXT[],
    "products" TEXT[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Agent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Call" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerCallId" TEXT NOT NULL,
    "fromNumber" TEXT NOT NULL,
    "campaign" TEXT NOT NULL,
    "product" TEXT NOT NULL,
    "status" "CallStatus" NOT NULL DEFAULT 'RECEIVED',
    "winnnerAgentId" TEXT,
    "endReason" TEXT,
    "isPriority" BOOLEAN NOT NULL DEFAULT false,
    "deadlineAt" TIMESTAMPTZ(3) NOT NULL,
    "deadlineExtended" BOOLEAN NOT NULL DEFAULT false,
    "ringExpiresAt" TIMESTAMPTZ(3),
    "providerCreatedAt" TIMESTAMPTZ(3) NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ringStartedAt" TIMESTAMPTZ(3),
    "assignedAt" TIMESTAMPTZ(3),
    "connectedAt" TIMESTAMPTZ(3),
    "endedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Call_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallOffer" (
    "id" TEXT NOT NULL,
    "callId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "status" "OfferStatus" NOT NULL DEFAULT 'PENDING',
    "reason" TEXT,
    "sendAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMPTZ(3),
    "respondedAt" TIMESTAMPTZ(3),

    CONSTRAINT "CallOffer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallEvent" (
    "id" SERIAL NOT NULL,
    "callId" TEXT NOT NULL,
    "agentId" TEXT,
    "type" TEXT NOT NULL,
    "data" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CallEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProviderEvent" (
    "provider" TEXT NOT NULL,
    "providerEventId" TEXT NOT NULL,
    "Type" TEXT NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProviderEvent_pkey" PRIMARY KEY ("provider","providerEventId")
);

-- CreateIndex
CREATE INDEX "Call_status_isPriority_receivedAt_idx" ON "Call"("status", "isPriority", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Call_provider_providerCallId_key" ON "Call"("provider", "providerCallId");

-- CreateIndex
CREATE INDEX "CallOffer_agentId_status_idx" ON "CallOffer"("agentId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CallOffer_callId_agentId_round_key" ON "CallOffer"("callId", "agentId", "round");

-- CreateIndex
CREATE INDEX "CallEvent_callId_createdAt_idx" ON "CallEvent"("callId", "createdAt");

-- AddForeignKey
ALTER TABLE "Call" ADD CONSTRAINT "Call_winnnerAgentId_fkey" FOREIGN KEY ("winnnerAgentId") REFERENCES "Agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallOffer" ADD CONSTRAINT "CallOffer_callId_fkey" FOREIGN KEY ("callId") REFERENCES "Call"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallOffer" ADD CONSTRAINT "CallOffer_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallEvent" ADD CONSTRAINT "CallEvent_callId_fkey" FOREIGN KEY ("callId") REFERENCES "Call"("id") ON DELETE CASCADE ON UPDATE CASCADE;
