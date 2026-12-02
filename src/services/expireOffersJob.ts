import "server-only";
import { prisma } from "@/lib/prisma";
import { isShopeeItemId, lookupProduct } from "@/services/shopeeClient";

/** Estados em que uma oferta vencida é apagada. Publicadas ficam no histórico. */
const DELETABLE = ["PENDING", "REJECTED"] as const;
/** Intervalo mínimo entre duas verificações da mesma oferta. */
const RECHECK_AFTER_MS = 6 * 60 * 60 * 1000;

export type ExpireSummary = {
  deletedByDeadline: number;
  checked: number;
  deletedByCheck: number;
  checkError: string | null;
};

/** Apaga pendentes/descartadas cujo prazo (expiresAt) já passou. Barato: uma query. */
export async function deleteExpiredOffers() {
  const { count } = await prisma.offer.deleteMany({
    where: { status: { in: [...DELETABLE] }, expiresAt: { lt: new Date() } },
  });
  return count;
}

/**
 * Considera a oferta encerrada se o produto saiu do programa de afiliados,
 * se o desconto caiu para menos da metade ou se o preço subiu mais de 10%.
 */
function hasEnded(stored: { price: number; discountPercent: number }, current: { price: number; discountPercent: number }) {
  if (stored.discountPercent > 0 && current.discountPercent < stored.discountPercent / 2) return true;
  if (current.price > stored.price * 1.1) return true;
  return false;
}

/**
 * Consulta na API as ofertas pendentes verificadas há mais tempo e apaga as que
 * acabaram. Respeita o orçamento de tempo; o resto fica para a próxima execução.
 */
export async function verifyPendingOffers(budgetMs: number): Promise<Omit<ExpireSummary, "deletedByDeadline">> {
  const deadline = Date.now() + budgetMs;
  const summary = { checked: 0, deletedByCheck: 0, checkError: null as string | null };

  const offers = await prisma.offer.findMany({
    where: {
      status: "PENDING",
      OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: new Date(Date.now() - RECHECK_AFTER_MS) } }],
    },
    select: { id: true, shopeeItemId: true, price: true, discountPercent: true },
    orderBy: [{ lastCheckedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
    take: 60,
  });

  for (const o of offers) {
    if (Date.now() > deadline - 4_000) break;
    if (!isShopeeItemId(o.shopeeItemId)) {
      // Oferta manual sem código: só o prazo informado vale. Marca como verificada para não travar a fila.
      await prisma.offer.update({ where: { id: o.id }, data: { lastCheckedAt: new Date() } });
      continue;
    }
    try {
      const current = await lookupProduct(o.shopeeItemId);
      summary.checked++;
      const stored = { price: Number(o.price), discountPercent: o.discountPercent };
      if (!current || hasEnded(stored, current)) {
        await prisma.offer.delete({ where: { id: o.id } });
        summary.deletedByCheck++;
      } else {
        await prisma.offer.update({
          where: { id: o.id },
          data: { lastCheckedAt: new Date(), ...(current.offerEndsAt && { expiresAt: current.offerEndsAt }) },
        });
      }
    } catch (err) {
      // API instável: para aqui e tenta o resto na próxima execução.
      summary.checkError = err instanceof Error ? err.message : String(err);
      break;
    }
  }
  return summary;
}

export async function runExpireOffers(budgetMs: number): Promise<ExpireSummary> {
  const deletedByDeadline = await deleteExpiredOffers();
  const rest = await verifyPendingOffers(budgetMs);
  return { deletedByDeadline, ...rest };
}
