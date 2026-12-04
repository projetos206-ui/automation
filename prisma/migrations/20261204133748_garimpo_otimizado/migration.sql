-- CreateEnum
CREATE TYPE "SearchRunStatus" AS ENUM ('SUCCESS', 'PARTIAL', 'ERROR');

-- CreateEnum
CREATE TYPE "UnknownCommissionPolicy" AS ENUM ('APPROVE', 'REJECT');

-- DropIndex
DROP INDEX "SearchRule_isActive_idx";

-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "maxResults" INTEGER,
ADD COLUMN     "minCommission" DOUBLE PRECISION,
ADD COLUMN     "minDiscount" INTEGER;

-- AlterTable
ALTER TABLE "Offer" ADD COLUMN     "commissionRate" DOUBLE PRECISION,
ADD COLUMN     "rediscountedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "SearchRule" ADD COLUMN     "lastDurationMs" INTEGER,
ADD COLUMN     "lastError" TEXT,
ADD COLUMN     "lastFound" INTEGER,
ADD COLUMN     "lastImported" INTEGER,
ADD COLUMN     "lastStatus" "SearchRunStatus",
ADD COLUMN     "lockedUntil" TIMESTAMP(3),
ALTER COLUMN "minDiscount" DROP NOT NULL,
ALTER COLUMN "minDiscount" DROP DEFAULT,
ALTER COLUMN "minCommission" DROP NOT NULL,
ALTER COLUMN "minCommission" DROP DEFAULT,
ALTER COLUMN "maxResults" DROP NOT NULL,
ALTER COLUMN "maxResults" DROP DEFAULT;

-- CreateTable
CREATE TABLE "GarimpoSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "minDiscount" INTEGER NOT NULL DEFAULT 15,
    "minCommission" DOUBLE PRECISION NOT NULL DEFAULT 3,
    "maxResults" INTEGER NOT NULL DEFAULT 15,
    "maxPages" INTEGER NOT NULL DEFAULT 2,
    "sortType" INTEGER NOT NULL DEFAULT 2,
    "concurrency" INTEGER NOT NULL DEFAULT 2,
    "cacheMinutes" INTEGER NOT NULL DEFAULT 10,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "unknownCommission" "UnknownCommissionPolicy" NOT NULL DEFAULT 'APPROVE',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GarimpoSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SearchRun" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "ruleId" TEXT,
    "categoryId" TEXT,
    "keyword" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "durationMs" INTEGER NOT NULL,
    "status" "SearchRunStatus" NOT NULL,
    "error" TEXT,
    "apiRequests" INTEGER NOT NULL DEFAULT 0,
    "cacheHit" BOOLEAN NOT NULL DEFAULT false,
    "pages" INTEGER NOT NULL DEFAULT 0,
    "found" INTEGER NOT NULL DEFAULT 0,
    "approved" INTEGER NOT NULL DEFAULT 0,
    "imported" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "rediscounted" INTEGER NOT NULL DEFAULT 0,
    "discardDiscount" INTEGER NOT NULL DEFAULT 0,
    "discardCommission" INTEGER NOT NULL DEFAULT 0,
    "discardStock" INTEGER NOT NULL DEFAULT 0,
    "discardDuplicate" INTEGER NOT NULL DEFAULT 0,
    "discardIncomplete" INTEGER NOT NULL DEFAULT 0,
    "discardInvalidPrice" INTEGER NOT NULL DEFAULT 0,
    "discardNoLink" INTEGER NOT NULL DEFAULT 0,
    "discardOverLimit" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SearchRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PriceHistory" (
    "id" TEXT NOT NULL,
    "shopeeItemId" TEXT NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "originalPrice" DECIMAL(12,2),
    "discountPercent" INTEGER NOT NULL,
    "commissionRate" DOUBLE PRECISION,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriceHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SearchCache" (
    "key" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SearchCache_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "SearchRun_startedAt_idx" ON "SearchRun"("startedAt");

-- CreateIndex
CREATE INDEX "SearchRun_categoryId_startedAt_idx" ON "SearchRun"("categoryId", "startedAt");

-- CreateIndex
CREATE INDEX "SearchRun_ruleId_startedAt_idx" ON "SearchRun"("ruleId", "startedAt");

-- CreateIndex
CREATE INDEX "PriceHistory_shopeeItemId_recordedAt_idx" ON "PriceHistory"("shopeeItemId", "recordedAt");

-- CreateIndex
CREATE INDEX "SearchCache_fetchedAt_idx" ON "SearchCache"("fetchedAt");

-- CreateIndex
CREATE INDEX "SearchRule_isActive_lastRunAt_idx" ON "SearchRule"("isActive", "lastRunAt");

-- AddForeignKey
ALTER TABLE "SearchRun" ADD CONSTRAINT "SearchRun_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "SearchRule"("id") ON DELETE SET NULL ON UPDATE CASCADE;
