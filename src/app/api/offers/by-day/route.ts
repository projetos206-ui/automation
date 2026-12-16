import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { HttpError, handleApiError, requireSession } from "@/lib/api";
import { buildOfferWhere, dayRange } from "@/lib/offer-filters";
import { offersQuerySchema } from "@/lib/validations";

export const dynamic = "force-dynamic";

/**
 * Ofertas de um dia (horário de Brasília) com os mesmos filtros da lista.
 * Publicadas nunca entram: a exclusão por dia é para limpar pendentes e descartadas.
 */
function whereForDay(req: Request): Prisma.OfferWhereInput {
  const params = Object.fromEntries(new URL(req.url).searchParams);
  const day = params.day ?? "";
  const range = /^\d{4}-\d{2}-\d{2}$/.test(day) ? dayRange(day) : null;
  if (!range) throw new HttpError(400, "Dia inválido (use AAAA-MM-DD)");

  // O dia substitui o filtro "A partir de".
  const q = { ...offersQuerySchema.parse(params), dateFrom: undefined, dateTo: undefined };
  if (q.status === "PUBLISHED") throw new HttpError(400, "Ofertas publicadas não são excluídas por dia");

  return {
    AND: [buildOfferWhere(q), { createdAt: range, status: q.status ?? { not: "PUBLISHED" } }],
  };
}

/** GET /api/offers/by-day?day=AAAA-MM-DD&<filtros> — quantas seriam excluídas. */
export async function GET(req: Request) {
  try {
    await requireSession();
    const count = await prisma.offer.count({ where: whereForDay(req) });
    return NextResponse.json({ count });
  } catch (e) {
    return handleApiError(e);
  }
}

/** DELETE /api/offers/by-day?day=AAAA-MM-DD&<filtros> — exclui as ofertas do dia. */
export async function DELETE(req: Request) {
  try {
    await requireSession();
    const { count } = await prisma.offer.deleteMany({ where: whereForDay(req) });
    return NextResponse.json({ deleted: count });
  } catch (e) {
    return handleApiError(e);
  }
}
