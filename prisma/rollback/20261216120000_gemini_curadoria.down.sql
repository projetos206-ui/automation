-- Desfaz a migração gemini_curadoria. Rodar manualmente (ex.: no SQL Editor do Neon)
-- e depois: DELETE FROM "_prisma_migrations" WHERE migration_name LIKE '%gemini_curadoria';
BEGIN;
ALTER TABLE "GarimpoSettings" DROP COLUMN "aiPickEnabled", DROP COLUMN "aiPickPrompt";
ALTER TABLE "SearchRun" DROP COLUMN "discardAi";
COMMIT;
