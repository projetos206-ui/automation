import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { encrypt, decrypt } from "@/lib/crypto";
import { handleApiError, readJson, requireSession } from "@/lib/api";
import { shopeeCredentialsSchema } from "@/lib/validations";

const ID = "shopee";

function mask(value: string) {
  return value.length <= 4 ? "****" : `${"*".repeat(Math.max(4, value.length - 4))}${value.slice(-4)}`;
}

/** Nunca devolve a secret key; só indica a origem e o App ID mascarado. */
export async function GET() {
  try {
    await requireSession();
    const row = await prisma.integrationCredential.findUnique({ where: { id: ID } });
    if (row) {
      return NextResponse.json({ source: "db", appIdMasked: mask(decrypt(row.appIdEnc)), updatedAt: row.updatedAt });
    }
    if (process.env.SHOPEE_APP_ID && process.env.SHOPEE_SECRET_KEY) {
      return NextResponse.json({ source: "env", appIdMasked: mask(process.env.SHOPEE_APP_ID), updatedAt: null });
    }
    return NextResponse.json({ source: "none", appIdMasked: null, updatedAt: null });
  } catch (e) {
    return handleApiError(e);
  }
}

export async function PUT(req: Request) {
  try {
    await requireSession();
    const { appId, secretKey } = shopeeCredentialsSchema.parse(await readJson(req));
    const data = { appIdEnc: encrypt(appId), secretKeyEnc: encrypt(secretKey) };
    await prisma.integrationCredential.upsert({ where: { id: ID }, update: data, create: { id: ID, ...data } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}

export async function DELETE() {
  try {
    await requireSession();
    await prisma.integrationCredential.deleteMany({ where: { id: ID } });
    return new NextResponse(null, { status: 204 });
  } catch (e) {
    return handleApiError(e);
  }
}
