import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, readJson, requireSession } from "@/lib/api";
import { ruleCreateSchema } from "@/lib/validations";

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
