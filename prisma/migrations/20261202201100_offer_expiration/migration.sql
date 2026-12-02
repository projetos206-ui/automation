-- AlterTable
ALTER TABLE "Offer" ADD COLUMN     "expiresAt" TIMESTAMP(3),
ADD COLUMN     "lastCheckedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Offer_status_expiresAt_idx" ON "Offer"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "Offer_status_lastCheckedAt_idx" ON "Offer"("status", "lastCheckedAt");
