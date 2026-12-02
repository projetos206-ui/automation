import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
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
 * Body: { categoryId, affiliateLink?, productUrl?, title, price, originalPrice?, imageUrl, generateText, aiText? }
 * Se `affiliateLink` não for um link curto de afiliado, ele é gerado pela Open API.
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
      const dup = await prisma.offer.findUnique({ where: { shopeeItemId: itemId }, select: { status: true } });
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

    const offer = await prisma.offer.create({
      data: {
        categoryId: input.categoryId,
        shopeeItemId: itemId ?? `manual-${randomUUID()}`,
        title: input.title,
        price: input.price,
        originalPrice: input.originalPrice ?? null,
        discountPercent,
        imageUrl: input.imageUrl,
        affiliateLink,
        expiresAt: input.expiresAt ?? null,
        aiText: text,
        status: "PENDING",
      },
      include: { category: offerCategorySelect },
    });

    return NextResponse.json({ offer: serializeOffer(offer), usedFallback }, { status: 201 });
  } catch (e) {
    return handleApiError(e);
  }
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

    const dateField = q.status === "PUBLISHED" ? "publishedAt" : "createdAt";
    const dateFilter: Prisma.DateTimeFilter = {};
    if (q.dateFrom) dateFilter.gte = q.dateFrom;
    if (q.dateTo) {
      const end = new Date(q.dateTo);
      // dateTo no formato YYYY-MM-DD inclui o dia inteiro
      if (end.getUTCHours() === 0 && end.getUTCMinutes() === 0) end.setUTCDate(end.getUTCDate() + 1);
      dateFilter.lt = end;
    }

    const where: Prisma.OfferWhereInput = {
      categoryId: q.categoryId,
      status: q.status,
      discountPercent: q.minDiscount !== undefined ? { gte: q.minDiscount } : undefined,
      title: q.search ? { contains: q.search, mode: "insensitive" } : undefined,
      ...(Object.keys(dateFilter).length ? { [dateField]: dateFilter } : {}),
      // Pendentes/descartadas com prazo vencido não aparecem (são apagadas pelo cron).
      // Atenção: expiresAt nulo = sem prazo, precisa aparecer (NOT com NULL esconderia essas).
      OR: [{ status: "PUBLISHED" }, { expiresAt: null }, { expiresAt: { gte: new Date() } }],
    };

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
