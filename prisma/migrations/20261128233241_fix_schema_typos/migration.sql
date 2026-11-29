ALTER TABLE "Call" RENAME COLUMN "winnnerAgentId" TO "winnerAgentId";
ALTER TABLE "Call" RENAME CONSTRAINT "Call_winnnerAgentId_fkey" TO "Call_winnerAgentId_fkey";
ALTER TABLE "Agent" RENAME COLUMN "campaings" TO "campaigns";
ALTER TABLE "CallOffer" RENAME COLUMN "sendAt" TO "sentAt";
ALTER TABLE "ProviderEvent" RENAME COLUMN "Type" TO "type";