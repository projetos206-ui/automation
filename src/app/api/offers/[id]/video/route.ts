import { prisma } from "@/lib/prisma";
import { HttpError, handleApiError, requireSession } from "@/lib/api";
import { SHOPEE_VIDEO_HOST } from "@/lib/validations";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: { id: string } };

/**
 * GET /api/offers/:id/video — baixa o vídeo do produto (para Shorts/Reels).
 * Mesmo motivo do proxy de imagem: o CDN da Shopee não envia CORS, então o
 * `<a download>` direto é ignorado. Só baixa a URL salva na oferta (nunca uma
 * URL vinda do cliente) e responde 404 quando a oferta não tem vídeo.
 * A resposta é repassada em stream, sem carregar o arquivo na memória.
 */
export async function GET(_req: Request, { params }: Ctx) {
  try {
    await requireSession();
    const offer = await prisma.offer.findUnique({
      where: { id: params.id },
      select: { videoUrl: true, shopeeItemId: true },
    });
    if (!offer) throw new HttpError(404, "Oferta não encontrada");
    if (!offer.videoUrl) throw new HttpError(404, "Esta oferta não tem vídeo");

    const url = new URL(offer.videoUrl);
    if (url.protocol !== "https:" || !SHOPEE_VIDEO_HOST.test(url.hostname)) {
      throw new HttpError(400, "Host de vídeo não permitido");
    }

    const upstream = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(50_000) });
    if (upstream.status === 403 || upstream.status === 404 || upstream.status === 410) {
      throw new HttpError(410, "O vídeo não está mais disponível na Shopee");
    }
    if (!upstream.ok || !upstream.body) throw new HttpError(502, "Falha ao baixar o vídeo");

    const contentType = upstream.headers.get("content-type") ?? "video/mp4";
    if (!contentType.startsWith("video/") && contentType !== "application/octet-stream") {
      throw new HttpError(502, "A Shopee não devolveu um vídeo");
    }
    const headers = new Headers({
      "Content-Type": contentType.startsWith("video/") ? contentType : "video/mp4",
      "Content-Disposition": `attachment; filename="oferta-${offer.shopeeItemId}.mp4"`,
      "Cache-Control": "private, max-age=3600",
    });
    const length = upstream.headers.get("content-length");
    if (length) headers.set("Content-Length", length);

    return new Response(upstream.body, { headers });
  } catch (e) {
    return handleApiError(e);
  }
}
