import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, readJson, requireSession } from "@/lib/api";
import { categoryUpdateSchema } from "@/lib/validations";

type Ctx = { params: { id: string } };

export async function PUT(req: Request, { params }: Ctx) {
  try {
    await requireSession();
    const data = categoryUpdateSchema.parse(await readJson(req));
    const category = await prisma.category.update({ where: { id: params.id }, data });
    return NextResponse.json(category);
  } catch (e) {
    return handleApiError(e);
  }
}

/** Remove a categoria junto com suas regras e ofertas (onDelete: Cascade). */
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    await requireSession();
    await prisma.category.delete({ where: { id: params.id } });
    return new NextResponse(null, { status: 204 });
  } catch (e) {
    return handleApiError(e);
  }
}
