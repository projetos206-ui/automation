-- Desfaz a migração busca_pelo_prompt. Rodar manualmente (ex.: no SQL Editor do Neon)
-- e depois: DELETE FROM "_prisma_migrations" WHERE migration_name LIKE '%busca_pelo_prompt';
BEGIN;
DELETE FROM "SearchRule" WHERE "fromPrompt" = true;
ALTER TABLE "SearchRule" DROP COLUMN "fromPrompt";
ALTER TABLE "GarimpoSettings" DROP COLUMN "promptRulesFor";
COMMIT;
