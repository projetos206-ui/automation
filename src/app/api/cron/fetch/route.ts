import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { runFetchOffers } from "@/services/fetchOffersJob";
import { runExpireOffers } from "@/services/expireOffersJob";
import { currentFetchWindow, nextFetchStart } from "@/services/garimpo/schedule";

export const maxDuration = 60; // aumente no plano Pro da Vercel se houver muitas regras
export const dynamic = "force-dynamic";

/**
 * Chamado a cada 5 min. A limpeza/verificação roda sempre; a busca de ofertas novas só
 * nos horários do garimpo (9h, 21h e meia-noite das datas duplas, ver garimpo/schedule.ts).
 */
const EXPIRE_BUDGET_MS = 10_000; // roda a cada 5 min: pouco tempo por vez já dá conta
const TOTAL_BUDGET_MS = 48_000;

function isAuthorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  // A Vercel Cron envia "Authorization: Bearer <CRON_SECRET>".
  const provided = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }
  try {
    const startedAt = Date.now();
    const expired = await runExpireOffers(EXPIRE_BUDGET_MS);
    const windowStart = currentFetchWindow();
    const nextFetch = nextFetchStart().toISOString();
    if (!windowStart) {
      console.log("[cron] fora do horário de busca", { expired, nextFetch });
      return NextResponse.json({ ok: true, fetched: false, nextFetch, expired, durationMs: Date.now() - startedAt });
    }
    const summary = await runFetchOffers({
      budgetMs: TOTAL_BUDGET_MS - (Date.now() - startedAt),
      notRunSince: windowStart,
    });
    console.log("[cron] concluído", { expired, summary });
    return NextResponse.json({
      ok: true,
      fetched: true,
      window: windowStart.toISOString(),
      nextFetch,
      ...summary,
      expired,
      durationMs: Date.now() - startedAt,
    });
  } catch (e) {
    console.error("[cron] erro", e);
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Erro" }, { status: 500 });
  }
}
