-- Curadoria das ofertas pelo Gemini
ALTER TABLE "GarimpoSettings" ADD COLUMN "aiPickEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "aiPickPrompt" TEXT NOT NULL DEFAULT '';

ALTER TABLE "SearchRun" ADD COLUMN "discardAi" INTEGER NOT NULL DEFAULT 0;
