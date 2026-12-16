import "server-only";
import type { Prisma } from "@prisma/client";
import type { z } from "zod";
import type { offersQuerySchema } from "@/lib/validations";

type OffersQuery = z.infer<typeof offersQuerySchema>;

/** Fuso usado para separar as ofertas por dia (Brasília, sem horário de verão desde 2019). */
export const APP_UTC_OFFSET = "-03:00";

/** Início e fim (exclusivo) de um dia YYYY-MM-DD no horário de Brasília. */
export function dayRange(day: string) {
  const start = new Date(`${day}T00:00:00${APP_UTC_OFFSET}`);
  if (Number.isNaN(start.getTime())) return null;
  return { gte: start, lt: new Date(start.getTime() + 86_400_000) };
}

/**
 * Filtro das ofertas usado pela lista e pela exclusão por dia.
 * Para status=PUBLISHED as datas filtram por publishedAt; nos demais, por createdAt.
 */
export function buildOfferWhere(q: Omit<OffersQuery, "page" | "pageSize">): Prisma.OfferWhereInput {
  const dateField = q.status === "PUBLISHED" ? "publishedAt" : "createdAt";
  const dateFilter: Prisma.DateTimeFilter = {};
  if (q.dateFrom) dateFilter.gte = q.dateFrom;
  if (q.dateTo) {
    const end = new Date(q.dateTo);
    // dateTo no formato YYYY-MM-DD inclui o dia inteiro
    if (end.getUTCHours() === 0 && end.getUTCMinutes() === 0) end.setUTCDate(end.getUTCDate() + 1);
    dateFilter.lt = end;
  }

  return {
    categoryId: q.categoryId,
    status: q.status,
    discountPercent: q.minDiscount !== undefined ? { gte: q.minDiscount } : undefined,
    title: q.search ? { contains: q.search, mode: "insensitive" } : undefined,
    ...(Object.keys(dateFilter).length ? { [dateField]: dateFilter } : {}),
    // Pendentes/descartadas com prazo vencido não aparecem (são apagadas pelo cron).
    // Atenção: expiresAt nulo = sem prazo, precisa aparecer (NOT com NULL esconderia essas).
    OR: [{ status: "PUBLISHED" }, { expiresAt: null }, { expiresAt: { gte: new Date() } }],
  };
}
