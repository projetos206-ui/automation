import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { runFetchOffers } from "@/services/fetchOffersJob";

export const maxDuration = 60; // aumente no plano Pro da Vercel se houver muitas regras
export const dynamic = "force-dynamic";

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
    const summary = await runFetchOffers();
    console.log("[cron] fetch concluído", summary);
    return NextResponse.json({ ok: true, durationMs: Date.now() - startedAt, ...summary });
  } catch (e) {
    console.error("[cron] erro", e);
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Erro" }, { status: 500 });
  }
}
