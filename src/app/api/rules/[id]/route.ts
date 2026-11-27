import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, readJson, requireSession } from "@/lib/api";
import { ruleUpdateSchema } from "@/lib/validations";

type Ctx = { params: { id: string } };
const include = { category: { select: { id: true, name: true, color: true } } } as const;

export async function PUT(req: Request, { params }: Ctx) {
  try {
    await requireSession();
    const data = ruleUpdateSchema.parse(await readJson(req));
    const rule = await prisma.searchRule.update({ where: { id: params.id }, data, include });
    return NextResponse.json(rule);
  } catch (e) {
    return handleApiError(e);
  }
}

export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    await requireSession();
    await prisma.searchRule.delete({ where: { id: params.id } });
    return new NextResponse(null, { status: 204 });
  } catch (e) {
    return handleApiError(e);
  }
}
