import { NextResponse } from "next/server";
import type { GarimpoSettings } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handleApiError, readJson, requireSession } from "@/lib/api";
import { garimpoSettingsSchema } from "@/lib/validations";
import { getGarimpoSettings } from "@/services/garimpo/settings";
import { syncPromptRules } from "@/services/garimpo/promptSearch";

export const maxDuration = 60; // salvar o prompt chama o Gemini para gerar as buscas

/** Configuração + as palavras-chave que o Gemini gerou a partir do prompt. */
async function toDTO(row: GarimpoSettings, promptError: string | null = null) {
  const { id: _id, updatedAt: _u, promptRulesFor: _p, ...settings } = row;
  const rules = await prisma.searchRule.findMany({
    where: { fromPrompt: true },
    select: { keyword: true },
    orderBy: { createdAt: "asc" },
  });
  return { ...settings, promptKeywords: rules.map((r) => r.keyword), promptError };
}

/** Configuração global do garimpo (filtros padrão, workers, cache, tentativas, busca pelo prompt). */
export async function GET() {
  try {
    await requireSession();
    return NextResponse.json(await toDTO(await getGarimpoSettings()));
  } catch (e) {
    return handleApiError(e);
  }
}

export async function PUT(req: Request) {
  try {
    await requireSession();
    const data = garimpoSettingsSchema.parse(await readJson(req));
    const row = await prisma.garimpoSettings.upsert({
      where: { id: "default" },
      create: { id: "default", ...data },
      update: data,
    });
    // Prompt novo: já gera as buscas (se o Gemini falhar, o garimpo tenta de novo ao rodar).
    let promptError: string | null = null;
    try {
      await syncPromptRules(row);
    } catch (err) {
      promptError = err instanceof Error ? err.message : String(err);
    }
    return NextResponse.json(await toDTO(row, promptError));
  } catch (e) {
    return handleApiError(e);
  }
}
