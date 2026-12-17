-- Desfaz a migração offer_video. Rodar manualmente (ex.: no SQL Editor do Neon)
-- e depois: DELETE FROM "_prisma_migrations" WHERE migration_name LIKE '%offer_video';
ALTER TABLE "Offer" DROP COLUMN "videoUrl";
