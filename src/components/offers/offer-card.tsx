"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Check,
  Clapperboard,
  Clock,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  Loader2,
  Pencil,
  RotateCcw,
  Send,
  Share2,
  Sparkles,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { CategoryBadge } from "@/components/offers/category-badge";
import { PublishDialog, TIKTOK_UPLOAD_URL } from "@/components/offers/publish-dialog";
import { useRegenerateText, useUpdateOfferStatus, useUpdateOfferText } from "@/hooks/use-api";
import type { OfferDTO } from "@/lib/types";
import { formatBRL, formatDateTime, formatTimeLeft } from "@/lib/utils";

async function copyToClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Fallback para contextos sem Clipboard API (ex.: http em rede local)
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

/** Busca a imagem pelo proxy da API (o CDN da Shopee não libera CORS para fetch/blob). */
async function fetchImageBlob(offer: OfferDTO) {
  const res = await fetch(`/api/offers/${offer.id}/image`);
  if (!res.ok) throw new Error("Falha ao baixar imagem");
  return res.blob();
}

const extOf = (type: string) => (type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg");

/** A área de transferência só aceita imagem em PNG: converte JPG/WebP via canvas. */
async function toPng(blob: Blob): Promise<Blob> {
  if (blob.type === "image/png") return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Falha ao converter imagem"))), "image/png"),
  );
}

/**
 * Copia só a imagem (PNG). Texto junto no mesmo item não adianta: o WhatsApp cola um formato só
 * e escolhe a imagem — o texto vai no 2º passo (legenda).
 */
async function copyImage(offer: OfferDTO) {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
    throw new Error("Este navegador não copia imagens. Use Chrome ou Edge atualizados.");
  }
  // Promessa direto no ClipboardItem: mantém o "clique do usuário" válido enquanto a imagem carrega.
  const png = fetchImageBlob(offer).then(toPng);
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

/** Compartilhamento nativo (celular / Windows): envia imagem + texto juntos para o WhatsApp. */
async function shareOffer(offer: OfferDTO, text: string) {
  const blob = await fetchImageBlob(offer);
  const file = new File([blob], `oferta-${offer.shopeeItemId}.${extOf(blob.type)}`, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text });
  else await navigator.share({ text });
}

async function downloadImage(offer: OfferDTO) {
  const blob = await fetchImageBlob(offer);
  const ext = extOf(blob.type);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `oferta-${offer.shopeeItemId}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Vídeo para Shorts/Reels: baixa pelo proxy (o CDN da Shopee não libera CORS para <a download>). */
async function downloadVideo(offer: OfferDTO) {
  const res = await fetch(`/api/offers/${offer.id}/video`);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? "Falha ao baixar o vídeo");
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `oferta-${offer.shopeeItemId}.mp4`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function OfferCard({ offer }: { offer: OfferDTO }) {
  const [publishOpen, setPublishOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadingVideo, setDownloadingVideo] = useState(false);
  const [showVideo, setShowVideo] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(offer.aiText ?? "");

  const statusMutation = useUpdateOfferStatus();
  const regenerate = useRegenerateText();
  const updateText = useUpdateOfferText();

  const text = offer.aiText ?? "";

  const [copyingBoth, setCopyingBoth] = useState(false);
  const [captionPending, setCaptionPending] = useState(false);
  const captionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (captionTimer.current) clearTimeout(captionTimer.current);
  }, []);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function"), []);
  const timeLeft = offer.expiresAt ? formatTimeLeft(offer.expiresAt) : null;

  async function handleCopy() {
    await copyToClipboard(text);
    setCopied(true);
    toast.success("Texto copiado!");
    setTimeout(() => setCopied(false), 2000);
  }

  async function copyCaption() {
    if (captionTimer.current) clearTimeout(captionTimer.current);
    setCaptionPending(false);
    await copyToClipboard(text);
    setCopied(true);
    toast.success("Legenda copiada! Cole (Ctrl+V) no campo de legenda da imagem e envie.");
    setTimeout(() => setCopied(false), 2000);
  }

  /**
   * A área de transferência guarda um item só: ao colar, o WhatsApp pega a imagem e ignora o texto.
   * Por isso é em 2 passos: 1) copia a imagem e cola na conversa; 2) copia o texto e cola na legenda.
   */
  async function handleCopyBoth() {
    if (captionPending) return copyCaption();
    setCopyingBoth(true);
    try {
      await copyImage(offer);
      setCaptionPending(true);
      captionTimer.current = setTimeout(() => setCaptionPending(false), 3 * 60_000);
      toast.success("1/2 Imagem copiada! Cole (Ctrl+V) na conversa do WhatsApp.", {
        description: "Depois clique em “Copiar legenda” e cole no campo de legenda.",
        duration: 15_000,
        action: { label: "Copiar legenda", onClick: () => void copyCaption() },
      });
    } catch (e) {
      // Sem suporte a imagem: ao menos o texto vai copiado.
      await copyToClipboard(text);
      toast.warning(`${e instanceof Error ? e.message : "Não foi possível copiar a imagem"} Só o texto foi copiado.`);
    } finally {
      setCopyingBoth(false);
    }
  }

  async function handleShare() {
    try {
      await shareOffer(offer, text);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return; // usuária fechou o menu
      toast.error(e instanceof Error ? e.message : "Não foi possível compartilhar");
    }
  }

  /**
   * TikTok: não dá para preencher o post por fora. Copia a legenda, abre o TikTok Studio
   * e baixa a imagem para enviar lá (o link na legenda do TikTok não é clicável).
   */
  async function handleTikTok() {
    await copyToClipboard(text);
    window.open(TIKTOK_UPLOAD_URL, "_blank", "noopener,noreferrer");
    toast.success("Legenda copiada e imagem baixada!", {
      description: "No TikTok, envie a imagem baixada e cole (Ctrl+V) a legenda.",
      duration: 15_000,
    });
    try {
      await downloadImage(offer);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao baixar a imagem");
    }
  }

  async function handleDownload() {
    setDownloading(true);
    try {
      await downloadImage(offer);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao baixar");
    } finally {
      setDownloading(false);
    }
  }

  async function handleDownloadVideo() {
    setDownloadingVideo(true);
    try {
      await downloadVideo(offer);
      await copyToClipboard(text);
      toast.success("Vídeo baixado e legenda copiada!", {
        description: "No YouTube Shorts ou Reels, envie o vídeo e cole (Ctrl+V) a legenda.",
        duration: 15_000,
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao baixar o vídeo");
    } finally {
      setDownloadingVideo(false);
    }
  }

  function handlePublish(where: string) {
    statusMutation.mutate(
      { id: offer.id, status: "PUBLISHED", publishedWhere: where },
      {
        onSuccess: () => {
          setPublishOpen(false);
          toast.success("Marcado como publicado");
        },
      },
    );
  }

  function handleReject() {
    statusMutation.mutate(
      { id: offer.id, status: "REJECTED" },
      {
        onSuccess: () =>
          toast("Oferta descartada", {
            action: {
              label: "Desfazer",
              onClick: () => statusMutation.mutate({ id: offer.id, status: "PENDING" }),
            },
          }),
      },
    );
  }

  function saveDraft() {
    updateText.mutate({ id: offer.id, aiText: draft }, { onSuccess: () => setEditing(false) });
  }

  const busy = statusMutation.isPending;

  return (
    <Card className="flex flex-col overflow-hidden">
      <div className="relative aspect-square bg-muted">
        {offer.videoUrl && showVideo ? (
          <video
            src={offer.videoUrl}
            poster={offer.imageUrl}
            controls
            autoPlay
            muted
            playsInline
            className="h-full w-full bg-black object-contain"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={offer.imageUrl} alt={offer.title} loading="lazy" className="h-full w-full object-cover" />
        )}
        {offer.videoUrl && (
          <button
            type="button"
            onClick={() => setShowVideo((v) => !v)}
            className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-md bg-black/70 px-2 py-1 text-xs font-medium text-white shadow hover:bg-black/85"
            title={showVideo ? "Mostrar a imagem" : "Ver o vídeo do produto"}
          >
            <Video className="h-3.5 w-3.5" /> {showVideo ? "Imagem" : "Vídeo"}
          </button>
        )}
        <CategoryBadge name={offer.category.name} color={offer.category.color} className="absolute left-2 top-2" />
        {offer.discountPercent > 0 && (
          <span className="absolute right-2 top-2 rounded-md bg-primary px-2 py-1 text-sm font-bold text-primary-foreground shadow">
            -{offer.discountPercent}%
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <h3 className="line-clamp-2 text-sm font-medium leading-snug" title={offer.title}>
            {offer.title}
          </h3>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-lg font-bold text-primary">{formatBRL(offer.price)}</span>
            {offer.originalPrice && (
              <span className="text-xs text-muted-foreground line-through">{formatBRL(offer.originalPrice)}</span>
            )}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Encontrada em {formatDateTime(offer.createdAt)}
            {offer.commissionRate != null && ` · comissão ${offer.commissionRate.toLocaleString("pt-BR")}%`}
          </p>
          {offer.rediscountedAt && (
            <p
              className="mt-1 inline-flex rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-medium text-emerald-800"
              title={`Desconto voltou em ${formatDateTime(offer.rediscountedAt)}`}
            >
              Voltou à promoção
            </p>
          )}
          {offer.status === "PENDING" && timeLeft && (
            <p
              className={`mt-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium ${
                new Date(offer.expiresAt!).getTime() - Date.now() < 24 * 3600_000
                  ? "bg-amber-100 text-amber-800"
                  : "bg-muted text-muted-foreground"
              }`}
              title={`Termina em ${formatDateTime(offer.expiresAt)}`}
            >
              <Clock className="h-3 w-3" /> Termina em {timeLeft}
            </p>
          )}
        </div>

        <div className="relative rounded-md border bg-muted/50 p-3">
          {editing ? (
            <div className="space-y-2">
              <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={8} maxLength={1000} />
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{draft.length} caracteres</span>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                    <X />
                  </Button>
                  <Button size="sm" onClick={saveDraft} disabled={updateText.isPending || !draft.trim()}>
                    {updateText.isPending ? <Loader2 className="animate-spin" /> : <Check />}
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <p className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words pr-6 text-sm">
                {text || <span className="italic text-muted-foreground">Sem texto gerado</span>}
              </p>
              <div className="absolute right-1 top-1 flex flex-col">
                <button
                  className="rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                  title="Editar texto"
                  onClick={() => {
                    setDraft(text);
                    setEditing(true);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  className="rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-50"
                  title="Regenerar com IA"
                  disabled={regenerate.isPending}
                  onClick={() => regenerate.mutate(offer.id)}
                >
                  {regenerate.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </>
          )}
        </div>

        <div className="mt-auto space-y-2">
          <Button
            variant={captionPending ? "default" : "secondary"}
            size="sm"
            className="w-full"
            onClick={handleCopyBoth}
            disabled={!text || copyingBoth}
          >
            {copyingBoth ? (
              <Loader2 className="animate-spin" />
            ) : copied ? (
              <Check />
            ) : captionPending ? (
              <Copy />
            ) : (
              <ImagePlus />
            )}
            {copied ? "Copiado" : captionPending ? "2/2 Copiar legenda" : "Copiar imagem + legenda"}
          </Button>
          <div className={`grid gap-2 ${canShare ? "grid-cols-3" : "grid-cols-2"}`}>
            <Button variant="outline" size="sm" onClick={handleCopy} disabled={!text} title="Copiar só o texto">
              <Copy />
              Só texto
            </Button>
            <Button variant="outline" size="sm" onClick={handleDownload} disabled={downloading} title="Baixar imagem">
              {downloading ? <Loader2 className="animate-spin" /> : <Download />}
              Imagem
            </Button>
            {canShare && (
              <Button variant="outline" size="sm" onClick={handleShare} disabled={!text} title="Compartilhar">
                <Share2 />
                Enviar
              </Button>
            )}
          </div>
          <Button
            variant="outline"
            size="sm"
            className="w-full"
            onClick={handleTikTok}
            disabled={!text}
            title="Copia a legenda, baixa a imagem e abre o TikTok Studio"
          >
            <Clapperboard />
            Postar no TikTok
          </Button>
          {offer.videoUrl && (
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={handleDownloadVideo}
              disabled={downloadingVideo}
              title="Baixa o vídeo do produto e copia a legenda para YouTube Shorts / Reels"
            >
              {downloadingVideo ? <Loader2 className="animate-spin" /> : <Video />}
              Baixar vídeo (Shorts/Reels)
            </Button>
          )}

          {offer.status === "PENDING" && (
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <Button size="sm" onClick={() => setPublishOpen(true)} disabled={busy}>
                <Send />
                Marcar como Publicado
              </Button>
              <Button size="sm" variant="ghost" onClick={handleReject} disabled={busy} title="Descartar">
                <Trash2 />
                <span className="sr-only sm:not-sr-only">Descartar</span>
              </Button>
            </div>
          )}

          {offer.status !== "PENDING" && (
            <div className="flex items-center justify-between gap-2">
              <Badge variant={offer.status === "PUBLISHED" ? "success" : "secondary"}>
                {offer.status === "PUBLISHED" ? `Publicado: ${offer.publishedWhere}` : "Descartado"}
              </Badge>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => statusMutation.mutate({ id: offer.id, status: "PENDING" })}
              >
                <RotateCcw />
                Reabrir
              </Button>
            </div>
          )}

          <a
            href={offer.affiliateLink}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-1 text-xs text-muted-foreground hover:text-primary"
          >
            <ExternalLink className="h-3 w-3" /> Abrir link de afiliado
          </a>
        </div>
      </div>

      <PublishDialog
        open={publishOpen}
        onOpenChange={setPublishOpen}
        onConfirm={handlePublish}
        loading={busy}
        offerTitle={offer.title}
      />
    </Card>
  );
}
