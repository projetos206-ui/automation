import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { buildOfferWhere } from "@/lib/offer-filters";
import { HttpError, handleApiError, readJson, requireSession } from "@/lib/api";
import { offerCreateSchema, offersQuerySchema } from "@/lib/validations";
import { offerCategorySelect, serializeOffer } from "@/lib/serializers";
import { generateOfferTextSafe } from "@/services/geminiService";
import {
  AffiliateLinkError,
  ensureAffiliateLink,
  parseShopeeProductUrl,
  resolveShopeeItemId,
} from "@/services/shopeeLink";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * POST /api/offers — cadastro manual / pelo favorito.
 * Body: { categoryId, affiliateLink?, productUrl?, title, price, originalPrice?, imageUrl, videoUrl?, generateText, aiText? }
 * Se `affiliateLink` não for um link curto de afiliado, ele é gerado pela Open API.
 * Produto já cadastrado (ex.: pelo garimpo) + `videoUrl`: só anexa o vídeo a ele (200, videoAttached).
 * Um vídeo por categoria: anexar um vídeo tira o das outras ofertas pendentes da mesma categoria
 * (as publicadas mantêm o delas). `videosReplaced` diz quantas perderam o vídeo.
 */
export async function POST(req: Request) {
  try {
    await requireSession();
    const input = offerCreateSchema.parse(await readJson(req));

    const category = await prisma.category.findUnique({ where: { id: input.categoryId }, select: { name: true } });
    if (!category) throw new HttpError(400, "Categoria não encontrada");

    // Usa o itemId real quando der para descobrir (evita duplicar com o cron).
    const itemId =
      (input.productUrl && parseShopeeProductUrl(input.productUrl)?.itemId) ||
      (input.affiliateLink && parseShopeeProductUrl(input.affiliateLink)?.itemId) ||
      (input.affiliateLink ? await resolveShopeeItemId(input.affiliateLink) : null);
    if (itemId) {
      const dup = await prisma.offer.findUnique({
        where: { shopeeItemId: itemId },
        select: { id: true, status: true, videoUrl: true, categoryId: true },
      });
      if (dup && input.videoUrl && dup.videoUrl !== input.videoUrl) {
        const [cleared, offer] = await prisma.$transaction([
          clearCategoryVideos(prisma, dup.categoryId, dup.id),
          prisma.offer.update({
            where: { id: dup.id },
            data: { videoUrl: input.videoUrl },
            include: { category: offerCategorySelect },
          }),
        ]);
        return NextResponse.json({
          offer: serializeOffer(offer),
          usedFallback: false,
          videoAttached: true,
          videosReplaced: cleared.count,
        });
      }
      if (dup) throw new HttpError(409, `Este produto já está cadastrado (status: ${dup.status.toLowerCase()})`);
    }

    let affiliateLink: string;
    try {
      affiliateLink = await ensureAffiliateLink({ affiliateLink: input.affiliateLink, productUrl: input.productUrl });
    } catch (err) {
      if (err instanceof AffiliateLinkError) throw new HttpError(400, err.message);
      throw err;
    }

    const discountPercent = input.originalPrice
      ? Math.max(0, Math.round((1 - input.price / input.originalPrice) * 100))
      : 0;

    const textInput = {
      title: input.title,
      price: input.price,
      originalPrice: input.originalPrice ?? null,
      discountPercent,
      affiliateLink,
      categoryName: category.name,
    };
    const { text, usedFallback } = input.generateText
      ? await generateOfferTextSafe(textInput)
      : { text: input.aiText!, usedFallback: false };

    const { offer, videosReplaced } = await prisma.$transaction(async (tx) => {
      const offer = await tx.offer.create({
        data: {
          categoryId: input.categoryId,
          shopeeItemId: itemId ?? `manual-${randomUUID()}`,
          title: input.title,
          price: input.price,
          originalPrice: input.originalPrice ?? null,
          discountPercent,
          imageUrl: input.imageUrl,
          videoUrl: input.videoUrl ?? null,
          affiliateLink,
          expiresAt: input.expiresAt ?? null,
          aiText: text,
          status: "PENDING",
        },
        include: { category: offerCategorySelect },
      });
      // Um vídeo por categoria: só tira o das outras quando esta traz vídeo.
      const cleared = input.videoUrl ? await clearCategoryVideos(tx, input.categoryId, offer.id) : { count: 0 };
      return { offer, videosReplaced: cleared.count };
    });

    return NextResponse.json(
      { offer: serializeOffer(offer), usedFallback, videosReplaced },
      { status: 201 },
    );
  } catch (e) {
    return handleApiError(e);
  }
}

/** Tira o vídeo das outras ofertas pendentes da categoria (fica no máximo um por categoria). */
function clearCategoryVideos(db: Prisma.TransactionClient, categoryId: string, keepId: string) {
  return db.offer.updateMany({
    where: { categoryId, status: "PENDING", videoUrl: { not: null }, id: { not: keepId } },
    data: { videoUrl: null },
  });
}

/**
 * GET /api/offers?categoryId=&status=&minDiscount=&dateFrom=&dateTo=&search=&page=&pageSize=
 * Para status=PUBLISHED as datas filtram por publishedAt; nos demais, por createdAt.
 */
export async function GET(req: Request) {
  try {
    await requireSession();
    const params = Object.fromEntries(new URL(req.url).searchParams);
    const q = offersQuerySchema.parse(params);

    const where = buildOfferWhere(q);

    const [total, offers] = await prisma.$transaction([
      prisma.offer.count({ where }),
      prisma.offer.findMany({
        where,
        include: { category: offerCategorySelect },
        orderBy: q.status === "PUBLISHED" ? { publishedAt: "desc" } : { createdAt: "desc" },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ]);

    return NextResponse.json({
      items: offers.map(serializeOffer),
      total,
      page: q.page,
      pageSize: q.pageSize,
      totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
    });
  } catch (e) {
    return handleApiError(e);
  }
}
