-- Desfaz a migração garimpo_otimizado. Rodar manualmente (ex.: no SQL Editor do Neon)
-- e depois: DELETE FROM "_prisma_migrations" WHERE migration_name LIKE '%garimpo_otimizado';
-- Regras sem valor próprio voltam com os padrões antigos (desconto 0, comissão 0, máximo 20).
BEGIN;
DROP TABLE IF EXISTS "SearchRun";
DROP TABLE IF EXISTS "PriceHistory";
DROP TABLE IF EXISTS "SearchCache";
DROP TABLE IF EXISTS "GarimpoSettings";
DROP INDEX IF EXISTS "SearchRule_isActive_lastRunAt_idx";
CREATE INDEX IF NOT EXISTS "SearchRule_isActive_idx" ON "SearchRule"("isActive");
UPDATE "SearchRule" SET "minDiscount" = COALESCE("minDiscount", 0), "minCommission" = COALESCE("minCommission", 0), "maxResults" = COALESCE("maxResults", 20);
ALTER TABLE "SearchRule"
  ALTER COLUMN "minDiscount" SET DEFAULT 0, ALTER COLUMN "minDiscount" SET NOT NULL,
  ALTER COLUMN "minCommission" SET DEFAULT 0, ALTER COLUMN "minCommission" SET NOT NULL,
  ALTER COLUMN "maxResults" SET DEFAULT 20, ALTER COLUMN "maxResults" SET NOT NULL,
  DROP COLUMN "lastDurationMs", DROP COLUMN "lastError", DROP COLUMN "lastFound",
  DROP COLUMN "lastImported", DROP COLUMN "lastStatus", DROP COLUMN "lockedUntil";
ALTER TABLE "Offer" DROP COLUMN "commissionRate", DROP COLUMN "rediscountedAt";
ALTER TABLE "Category" DROP COLUMN "maxResults", DROP COLUMN "minCommission", DROP COLUMN "minDiscount";
DROP TYPE IF EXISTS "SearchRunStatus";
DROP TYPE IF EXISTS "UnknownCommissionPolicy";
COMMIT;
