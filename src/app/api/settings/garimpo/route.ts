import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, readJson, requireSession } from "@/lib/api";
import { garimpoSettingsSchema } from "@/lib/validations";
import { getGarimpoSettings } from "@/services/garimpo/settings";

/** Configuração global do garimpo (filtros padrão, workers, cache, tentativas). */
export async function GET() {
  try {
    await requireSession();
    const { id: _id, updatedAt: _u, ...settings } = await getGarimpoSettings();
    return NextResponse.json(settings);
  } catch (e) {
    return handleApiError(e);
  }
}

export async function PUT(req: Request) {
  try {
    await requireSession();
    const data = garimpoSettingsSchema.parse(await readJson(req));
    const { id: _id, updatedAt: _u, ...settings } = await prisma.garimpoSettings.upsert({
      where: { id: "default" },
      create: { id: "default", ...data },
      update: data,
    });
    return NextResponse.json(settings);
  } catch (e) {
    return handleApiError(e);
  }
}
