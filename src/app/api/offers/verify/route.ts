import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireSession } from "@/lib/api";
import { runExpireOffers } from "@/services/expireOffersJob";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/offers/verify — "Verificar ofertas" pelo dashboard: apaga as vencidas
 * e confere na API se o desconto das pendentes ainda vale (mesma lógica do cron).
 */
export async function POST() {
  try {
    await requireSession();
    const result = await runExpireOffers(42_000);
    const pendingUnchecked = await prisma.offer.count({
      where: {
        status: "PENDING",
        OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: new Date(Date.now() - 6 * 60 * 60 * 1000) } }],
      },
    });
    return NextResponse.json({ ...result, remaining: pendingUnchecked });
  } catch (e) {
    return handleApiError(e);
  }
}
