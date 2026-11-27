import { prisma } from "@/lib/prisma";
import { HttpError, handleApiError, requireSession } from "@/lib/api";
import { SHOPEE_IMAGE_HOST as ALLOWED_HOST } from "@/lib/validations";

type Ctx = { params: { id: string } };

/**
 * Proxy de download da imagem: o CDN da Shopee não envia CORS, então
 * `fetch` direto no navegador falha e `<a download>` é ignorado entre origens.
 * Só baixa a URL salva na oferta (nunca uma URL vinda do cliente).
 */
export async function GET(_req: Request, { params }: Ctx) {
  try {
    await requireSession();
    const offer = await prisma.offer.findUnique({
      where: { id: params.id },
      select: { imageUrl: true, shopeeItemId: true },
    });
    if (!offer) throw new HttpError(404, "Oferta não encontrada");

    const url = new URL(offer.imageUrl);
    if (url.protocol !== "https:" || !ALLOWED_HOST.test(url.hostname)) {
      throw new HttpError(400, "Host de imagem não permitido");
    }

    const upstream = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (!upstream.ok || !upstream.body) throw new HttpError(502, "Falha ao baixar imagem");

    const contentType = upstream.headers.get("content-type") ?? "image/jpeg";
    const ext = contentType.includes("png") ? "png" : contentType.includes("webp") ? "webp" : "jpg";

    return new Response(upstream.body, {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="oferta-${offer.shopeeItemId}.${ext}"`,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (e) {
    return handleApiError(e);
  }
}
