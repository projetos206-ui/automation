import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, readJson, requireSession } from "@/lib/api";
import { offerStatusUpdateSchema } from "@/lib/validations";
import { offerCategorySelect, serializeOffer } from "@/lib/serializers";

type Ctx = { params: { id: string } };

/** PATCH /api/offers/[id]/status  body: { status, publishedWhere? } */
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    await requireSession();
    const { status, publishedWhere } = offerStatusUpdateSchema.parse(await readJson(req));

    const offer = await prisma.offer.update({
      where: { id: params.id },
      data:
        status === "PUBLISHED"
          ? { status, publishedWhere, publishedAt: new Date() }
          : { status, publishedWhere: null, publishedAt: null },
      include: { category: offerCategorySelect },
    });

    return NextResponse.json(serializeOffer(offer));
  } catch (e) {
    return handleApiError(e);
  }
}
