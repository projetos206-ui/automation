import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, readJson, requireSession } from "@/lib/api";
import { offerTextUpdateSchema } from "@/lib/validations";
import { offerCategorySelect, serializeOffer } from "@/lib/serializers";

type Ctx = { params: { id: string } };

/** PATCH /api/offers/[id] — edição manual do texto da IA. */
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    await requireSession();
    const { aiText } = offerTextUpdateSchema.parse(await readJson(req));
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
