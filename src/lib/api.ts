import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { getSession } from "@/lib/auth";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Defesa em profundidade: além do middleware, cada rota confere a sessão. */
export async function requireSession() {
  const session = await getSession();
  if (!session) throw new HttpError(401, "Não autenticado");
  return session;
}

export function handleApiError(error: unknown) {
  if (error instanceof HttpError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof ZodError) {
    return NextResponse.json(
      { error: error.issues[0]?.message ?? "Dados inválidos", issues: error.flatten() },
      { status: 400 },
    );
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return NextResponse.json({ error: "Registro duplicado" }, { status: 409 });
    if (error.code === "P2025") return NextResponse.json({ error: "Registro não encontrado" }, { status: 404 });
    if (error.code === "P2003") return NextResponse.json({ error: "Referência inválida" }, { status: 400 });
  }
  console.error(error);
  return NextResponse.json({ error: "Erro interno" }, { status: 500 });
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new HttpError(400, "JSON inválido");
  }
}
