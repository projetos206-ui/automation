import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, readJson, requireSession } from "@/lib/api";
import { categoryCreateSchema } from "@/lib/validations";

export async function GET() {
  try {
    await requireSession();
    const categories = await prisma.category.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { offers: true, rules: true } } },
    });
    return NextResponse.json(categories);
  } catch (e) {
    return handleApiError(e);
  }
}

export async function POST(req: Request) {
  try {
    await requireSession();
    const data = categoryCreateSchema.parse(await readJson(req));
    const category = await prisma.category.create({ data });
    return NextResponse.json(category, { status: 201 });
  } catch (e) {
    return handleApiError(e);
  }
}
