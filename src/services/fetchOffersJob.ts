import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { FetchRunSummary } from "@/lib/types";
import { generateShortLink, searchOffers, type ShopeeProduct } from "@/services/shopeeClient";
import { generateOfferTextSafe } from "@/services/geminiService";

const CONCURRENCY = 3;

async function mapWithConcurrency<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  const queue = [...items];
  const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) {
      const item = queue.shift()!;
      await fn(item);
    }
  });
  await Promise.all(workers);
}

async function resolveAffiliateLink(p: ShopeeProduct) {
  try {
    return await generateShortLink(p.itemId, { shopId: p.shopId, originUrl: p.productLink });
  } catch (err) {
    // offerLink já é um link de afiliado válido; usamos como fallback.
    console.warn(`[cron] short link falhou para ${p.itemId}:`, err instanceof Error ? err.message : err);
    return p.offerLink;
  }
}

/**
 * Busca ofertas para as regras ativas (ou uma regra específica), gera texto
 * com IA e salva como PENDING. Itens já existentes (shopeeItemId) são ignorados.
 */
export async function runFetchOffers(opts: { ruleId?: string } = {}): Promise<FetchRunSummary> {
  const rules = await prisma.searchRule.findMany({
    where: opts.ruleId ? { id: opts.ruleId } : { isActive: true },
    include: { category: { select: { name: true } } },
  });

  const summary: FetchRunSummary = { rulesProcessed: 0, found: 0, created: 0, skipped: 0, errors: [] };

  for (const rule of rules) {
    try {
      const products = await searchOffers(rule.keyword, {
        maxResults: rule.maxResults,
        minDiscount: rule.minDiscount,
        minCommission: rule.minCommission,
      });
      summary.found += products.length;

      const existing = await prisma.offer.findMany({
        where: { shopeeItemId: { in: products.map((p) => p.itemId) } },
        select: { shopeeItemId: true },
      });
      const existingIds = new Set(existing.map((e) => e.shopeeItemId));
      const fresh = products.filter((p) => !existingIds.has(p.itemId));
      summary.skipped += products.length - fresh.length;

      await mapWithConcurrency(fresh, CONCURRENCY, async (p) => {
        const affiliateLink = await resolveAffiliateLink(p);
        const { text } = await generateOfferTextSafe({
          title: p.productName,
          price: p.price,
          originalPrice: p.originalPrice,
          discountPercent: p.discountPercent,
          affiliateLink,
          categoryName: rule.category.name,
        });
        try {
          await prisma.offer.create({
            data: {
              categoryId: rule.categoryId,
              shopeeItemId: p.itemId,
              title: p.productName,
              price: p.price,
              originalPrice: p.originalPrice,
              discountPercent: p.discountPercent,
              imageUrl: p.imageUrl,
              affiliateLink,
              aiText: text,
              status: "PENDING",
            },
          });
          summary.created++;
        } catch (err) {
          // Mesmo item encontrado por outra regra em paralelo.
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") summary.skipped++;
          else throw err;
        }
      });

      await prisma.searchRule.update({ where: { id: rule.id }, data: { lastRunAt: new Date() } });
      summary.rulesProcessed++;
    } catch (err) {
      summary.errors.push({
        ruleId: rule.id,
        keyword: rule.keyword,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return summary;
}
