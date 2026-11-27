import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { HttpError, handleApiError, requireSession } from "@/lib/api";
import { offerCategorySelect, serializeOffer } from "@/lib/serializers";
import { generateOfferText } from "@/services/geminiService";

type Ctx = { params: { id: string } };

export const maxDuration = 30;

/** POST /api/offers/[id]/regenerate — gera um novo texto com o Gemini. */
export async function POST(_req: Request, { params }: Ctx) {
  try {
    await requireSession();
    const current = await prisma.offer.findUnique({
      where: { id: params.id },
      include: { category: offerCategorySelect },
    });
    if (!current) throw new HttpError(404, "Oferta não encontrada");

    let aiText: string;
    try {
      aiText = await generateOfferText({
        title: current.title,
        price: Number(current.price),
        originalPrice: current.originalPrice ? Number(current.originalPrice) : null,
        discountPercent: current.discountPercent,
        affiliateLink: current.affiliateLink,
        categoryName: current.category.name,
      });
    } catch (err) {
      throw new HttpError(502, `Falha ao gerar texto: ${err instanceof Error ? err.message : "erro do Gemini"}`);
    }

    const offer = await prisma.offer.update({
      where: { id: params.id },
      data: { aiText },
      include: { category: offerCategorySelect },
    });
    return NextResponse.json(serializeOffer(offer));
  } catch (e) {
    return handleApiError(e);
  }
}
