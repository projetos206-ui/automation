import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, readJson, requireSession } from "@/lib/api";
import { ruleBulkSchema, ruleCreateSchema } from "@/lib/validations";

const include = { category: { select: { id: true, name: true, color: true } } } as const;

export async function GET() {
  try {
    await requireSession();
    const rules = await prisma.searchRule.findMany({ orderBy: { createdAt: "desc" }, include });
    return NextResponse.json(rules);
  } catch (e) {
    return handleApiError(e);
  }
}

/** PATCH /api/rules  body: { isActive, ids?, categoryId? } — ativa/desativa as regras filtradas (ou todas). */
export async function PATCH(req: Request) {
  try {
    await requireSession();
    const { isActive, categoryId, ids } = ruleBulkSchema.parse(await readJson(req));
    if (ids && !ids.length) return NextResponse.json({ updated: 0 });
    const { count } = await prisma.searchRule.updateMany({
      where: { ...(ids && { id: { in: ids } }), ...(categoryId && { categoryId }), isActive: !isActive },
      data: { isActive },
    });
    return NextResponse.json({ updated: count });
  } catch (e) {
    return handleApiError(e);
  }
}

export async function POST(req: Request) {
  try {
    await requireSession();
    const data = ruleCreateSchema.parse(await readJson(req));
    const rule = await prisma.searchRule.create({ data, include });
    return NextResponse.json(rule, { status: 201 });
  } catch (e) {
    return handleApiError(e);
  }
}
