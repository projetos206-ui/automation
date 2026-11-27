import { NextResponse } from "next/server";
import { handleApiError, readJson, requireSession } from "@/lib/api";
import { runRulesSchema } from "@/lib/validations";
import { runFetchOffers } from "@/services/fetchOffersJob";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** Execução manual ("Buscar agora") pelo dashboard; mesma lógica do cron. */
export async function POST(req: Request) {
  try {
    await requireSession();
    const body = req.headers.get("content-length") === "0" ? {} : await readJson(req).catch(() => ({}));
    const { ruleId } = runRulesSchema.parse(body);
    const summary = await runFetchOffers({ ruleId });
    return NextResponse.json(summary);
  } catch (e) {
    return handleApiError(e);
  }
}
