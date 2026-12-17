import type { Category, Offer } from "@prisma/client";
import type { OfferDTO } from "@/lib/types";

type OfferWithCategory = Offer & { category: Pick<Category, "id" | "name" | "color"> };

export function serializeOffer(o: OfferWithCategory): OfferDTO {
  return {
    id: o.id,
    categoryId: o.categoryId,
    shopeeItemId: o.shopeeItemId,
    title: o.title,
    price: Number(o.price),
    originalPrice: o.originalPrice === null ? null : Number(o.originalPrice),
    discountPercent: o.discountPercent,
    imageUrl: o.imageUrl,
    videoUrl: o.videoUrl,
    affiliateLink: o.affiliateLink,
    aiText: o.aiText,
    status: o.status,
    publishedAt: o.publishedAt?.toISOString() ?? null,
    publishedWhere: o.publishedWhere,
    expiresAt: o.expiresAt?.toISOString() ?? null,
    lastCheckedAt: o.lastCheckedAt?.toISOString() ?? null,
    commissionRate: o.commissionRate,
    rediscountedAt: o.rediscountedAt?.toISOString() ?? null,
    createdAt: o.createdAt.toISOString(),
    category: { id: o.category.id, name: o.category.name, color: o.category.color },
  };
}

export const offerCategorySelect = { select: { id: true, name: true, color: true } } as const;
