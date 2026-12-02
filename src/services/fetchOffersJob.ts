import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { FetchRunSummary } from "@/lib/types";
import { generateShortLink, searchOffers, type ShopeeProduct } from "@/services/shopeeClient";
import { generateOfferTextSafe } from "@/services/geminiService";

const CONCURRENCY = 3;
/** Tempo padrão por execução: fica abaixo do limite de 60 s da Vercel (Hobby). */
export const DEFAULT_BUDGET_MS = 45_000;
/** Margem para não começar um produto que não dá tempo de terminar (link + texto). */
const PER_ITEM_RESERVE_MS = 8_000;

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

/**
 * A busca já devolve `offerLink`, o link de afiliado do produto; usá-lo evita uma
 * chamada extra à API (que é instável). Só gera um link curto se ele vier vazio.
 */
async function resolveAffiliateLink(p: ShopeeProduct): Promise<string | null> {
  if (p.offerLink) return p.offerLink;
  try {
    return await generateShortLink(p.itemId, { shopId: p.shopId, originUrl: p.productLink });
  } catch (err) {
    console.warn(`[fetch] short link falhou para ${p.itemId}:`, err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Busca ofertas para as regras ativas (ou uma regra específica), gera texto
 * com IA e salva como PENDING. Itens já existentes (shopeeItemId) são ignorados.
 *
 * Trabalha dentro de um orçamento de tempo: começa pelas regras que rodaram há
 * mais tempo e para antes do limite. Uma regra só recebe `lastRunAt` quando
 * termina por completo, então a próxima execução continua de onde parou.
 */
export async function runFetchOffers(opts: { ruleId?: string; budgetMs?: number } = {}): Promise<FetchRunSummary> {
  const deadline = Date.now() + (opts.budgetMs ?? DEFAULT_BUDGET_MS);
  const timeLeft = () => deadline - Date.now();

  const rules = await prisma.searchRule.findMany({
    where: opts.ruleId ? { id: opts.ruleId } : { isActive: true },
    include: { category: { select: { name: true } } },
    orderBy: [{ lastRunAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
  });

  const summary: FetchRunSummary = {
    rulesProcessed: 0,
    rulesRemaining: 0,
    found: 0,
    created: 0,
    skipped: 0,
    errors: [],
  };

  for (const rule of rules) {
    if (timeLeft() < PER_ITEM_RESERVE_MS * 2) {
      summary.rulesRemaining++;
      continue;
    }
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

      let complete = true;
      await mapWithConcurrency(fresh, CONCURRENCY, async (p) => {
        if (timeLeft() < PER_ITEM_RESERVE_MS) {
          complete = false; // fica para a próxima execução
          return;
        }
        const affiliateLink = await resolveAffiliateLink(p);
        if (!affiliateLink) {
          complete = false; // sem link de afiliado não dá para publicar; tenta na próxima rodada
          return;
        }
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
              expiresAt: p.offerEndsAt,
              lastCheckedAt: new Date(),
            },
          });
          summary.created++;
        } catch (err) {
          // Mesmo item encontrado por outra regra em paralelo.
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") summary.skipped++;
          else throw err;
        }
      });

      if (complete) {
        await prisma.searchRule.update({ where: { id: rule.id }, data: { lastRunAt: new Date() } });
        summary.rulesProcessed++;
      } else {
        summary.rulesRemaining++;
      }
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
