import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireSession } from "@/lib/api";
import type { StatsDTO } from "@/lib/types";

export const dynamic = "force-dynamic";

const TZ = "America/Sao_Paulo";
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const dayLabel = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, weekday: "short", day: "2-digit" });

export async function GET() {
  try {
    await requireSession();

    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [grouped, published, categories, perCategory] = await Promise.all([
      prisma.offer.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.offer.findMany({
        where: { status: "PUBLISHED", publishedAt: { gte: since } },
        select: { publishedAt: true },
      }),
      prisma.category.findMany({ select: { id: true, name: true, color: true }, orderBy: { name: "asc" } }),
      prisma.offer.groupBy({
        by: ["categoryId", "status"],
        where: { status: { in: ["PENDING", "PUBLISHED"] } },
        _count: { _all: true },
      }),
    ]);

    const counts: StatsDTO["counts"] = { PENDING: 0, PUBLISHED: 0, REJECTED: 0 };
    for (const g of grouped) counts[g.status] = g._count._all;

    // Últimos 7 dias (hoje incluso), no fuso de São Paulo.
    const days: StatsDTO["last7Days"] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
      days.push({ date: dayKey.format(d), label: dayLabel.format(d), count: 0 });
    }
    const index = new Map(days.map((d, i) => [d.date, i]));
    for (const p of published) {
      const i = index.get(dayKey.format(p.publishedAt!));
      if (i !== undefined) days[i].count++;
    }

    const byCategory = categories.map((c) => ({
      ...c,
      pending: perCategory.find((p) => p.categoryId === c.id && p.status === "PENDING")?._count._all ?? 0,
      published: perCategory.find((p) => p.categoryId === c.id && p.status === "PUBLISHED")?._count._all ?? 0,
    }));

    const body: StatsDTO = { counts, last7Days: days, byCategory };
    return NextResponse.json(body);
  } catch (e) {
    return handleApiError(e);
  }
}
