-- Busca pelo prompt: o Gemini gera as palavras-chave a partir do prompt
ALTER TABLE "SearchRule" ADD COLUMN "fromPrompt" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "GarimpoSettings" ADD COLUMN "promptRulesFor" TEXT NOT NULL DEFAULT '';
