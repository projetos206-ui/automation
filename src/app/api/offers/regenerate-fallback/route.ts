import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireSession } from "@/lib/api";
import { FALLBACK_MARKER, generateOfferText } from "@/services/geminiService";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BUDGET_MS = 40_000;
const where = { status: "PENDING" as const, aiText: { startsWith: FALLBACK_MARKER } };

/** GET — quantas ofertas pendentes estão com o texto padrão (Gemini falhou). */
export async function GET() {
  try {
    await requireSession();
    return NextResponse.json({ count: await prisma.offer.count({ where }) });
  } catch (e) {
    return handleApiError(e);
  }
}

/**
 * POST — reescreve com o Gemini os textos padrão, em lotes que cabem no limite
 * de tempo da Vercel. O cliente chama de novo enquanto `remaining > 0`.
 */
export async function POST() {
  try {
    await requireSession();
    const deadline = Date.now() + BUDGET_MS;
    const offers = await prisma.offer.findMany({
      where,
      include: { category: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 40,
    });

    let updated = 0;
    let lastError: string | null = null;
    for (const o of offers) {
      if (Date.now() > deadline - 5_000) break;
      try {
        const aiText = await generateOfferText({
          title: o.title,
          price: Number(o.price),
          originalPrice: o.originalPrice ? Number(o.originalPrice) : null,
          discountPercent: o.discountPercent,
          affiliateLink: o.affiliateLink,
          categoryName: o.category.name,
        });
        await prisma.offer.update({ where: { id: o.id }, data: { aiText } });
        updated++;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        break; // Gemini fora do ar ou limite atingido: para e deixa o resto para depois
      }
    }

    const remaining = await prisma.offer.count({ where });
    return NextResponse.json({ updated, remaining, error: lastError });
  } catch (e) {
    return handleApiError(e);
  }
}
