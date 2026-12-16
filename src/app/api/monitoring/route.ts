import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireSession } from "@/lib/api";
import { monitoringQuerySchema } from "@/lib/validations";

export const dynamic = "force-dynamic";

const SUM_FIELDS = {
  apiRequests: true,
  found: true,
  approved: true,
  imported: true,
  updated: true,
  rediscounted: true,
  durationMs: true,
  discardDiscount: true,
  discardCommission: true,
  discardStock: true,
  discardDuplicate: true,
  discardIncomplete: true,
  discardInvalidPrice: true,
  discardNoLink: true,
  discardOverLimit: true,
  discardAi: true,
} as const;

/**
 * GET /api/monitoring?days=7&categoryId=&ruleId=
 * Números do garimpo no período (tabela SearchRun) + estado atual da fila (SearchRule).
 * Tudo agregado no banco: nada de carregar milhares de linhas.
 */
export async function GET(req: Request) {
  try {
    await requireSession();
    const q = monitoringQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
    const since = new Date(Date.now() - q.days * 86_400_000);
    const where: Prisma.SearchRunWhereInput = {
      startedAt: { gte: since },
      ...(q.categoryId && { categoryId: q.categoryId }),
      ...(q.ruleId && { ruleId: q.ruleId }),
    };
    const ruleWhere: Prisma.SearchRuleWhereInput = {
      isActive: true,
      ...(q.categoryId && { categoryId: q.categoryId }),
      ...(q.ruleId && { id: q.ruleId }),
    };
    const now = new Date();

    const [totals, errors, cacheHits, byKeyword, scheduled, running, lastError, lastOk, neverRun, recentErrors] =
      await Promise.all([
        prisma.searchRun.aggregate({ where, _count: { _all: true }, _sum: SUM_FIELDS, _avg: { durationMs: true } }),
        prisma.searchRun.count({ where: { ...where, status: "ERROR" } }),
        prisma.searchRun.count({ where: { ...where, cacheHit: true } }),
        prisma.searchRun.groupBy({
          by: ["ruleId", "keyword", "categoryId"],
          where,
          _count: { _all: true },
          _sum: { found: true, approved: true, imported: true, discardDuplicate: true, apiRequests: true },
          _avg: { durationMs: true },
          orderBy: { _sum: { imported: "desc" } },
          take: 100,
        }),
        prisma.searchRule.count({ where: ruleWhere }),
        prisma.searchRule.count({ where: { ...ruleWhere, lockedUntil: { gt: now } } }),
        prisma.searchRule.count({ where: { ...ruleWhere, lastStatus: "ERROR" } }),
        prisma.searchRule.count({ where: { ...ruleWhere, lastStatus: "SUCCESS" } }),
        prisma.searchRule.count({ where: { ...ruleWhere, lastRunAt: null } }),
        prisma.searchRun.findMany({
          where: { ...where, status: "ERROR" },
          orderBy: { startedAt: "desc" },
          take: 10,
          select: { keyword: true, startedAt: true, error: true },
        }),
      ]);

    // Erros por palavra-chave (groupBy não conta condicionalmente).
    const errorsByRule = await prisma.searchRun.groupBy({
      by: ["ruleId"],
      where: { ...where, status: "ERROR" },
      _count: { _all: true },
    });
    const errMap = new Map(errorsByRule.map((e) => [e.ruleId, e._count._all]));
    const s = totals._sum;

    return NextResponse.json({
      days: q.days,
      queue: { scheduled, running, ok: lastOk, error: lastError, neverRun },
      totals: {
        executed: totals._count._all,
        errors,
        cacheHits,
        apiRequests: s.apiRequests ?? 0,
        found: s.found ?? 0,
        approved: s.approved ?? 0,
        imported: s.imported ?? 0,
        updated: s.updated ?? 0,
        rediscounted: s.rediscounted ?? 0,
        duplicates: s.discardDuplicate ?? 0,
        avgDurationMs: Math.round(totals._avg.durationMs ?? 0),
        totalDurationMs: s.durationMs ?? 0,
      },
      discards: {
        discount: s.discardDiscount ?? 0,
        commission: s.discardCommission ?? 0,
        stock: s.discardStock ?? 0,
        duplicate: s.discardDuplicate ?? 0,
        incomplete: s.discardIncomplete ?? 0,
        invalidPrice: s.discardInvalidPrice ?? 0,
        noLink: s.discardNoLink ?? 0,
        overLimit: s.discardOverLimit ?? 0,
        aiRejected: s.discardAi ?? 0,
        apiError: errors,
      },
      byKeyword: byKeyword.map((k) => ({
        ruleId: k.ruleId,
        keyword: k.keyword,
        categoryId: k.categoryId,
        runs: k._count._all,
        errors: errMap.get(k.ruleId) ?? 0,
        found: k._sum.found ?? 0,
        approved: k._sum.approved ?? 0,
        imported: k._sum.imported ?? 0,
        duplicates: k._sum.discardDuplicate ?? 0,
        apiRequests: k._sum.apiRequests ?? 0,
        avgDurationMs: Math.round(k._avg.durationMs ?? 0),
      })),
      recentErrors,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
