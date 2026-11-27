"use client";

import { useState } from "react";
import { toast } from "sonner";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Pencil,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { CategoryBadge } from "@/components/offers/category-badge";
import { PublishDialog } from "@/components/offers/publish-dialog";
import { useRegenerateText, useUpdateOfferStatus, useUpdateOfferText } from "@/hooks/use-api";
import type { OfferDTO } from "@/lib/types";
import { formatBRL, formatDateTime } from "@/lib/utils";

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

async function downloadImage(offer: OfferDTO) {
  // Passa pelo proxy da API (o CDN da Shopee não libera CORS para fetch/blob).
  const res = await fetch(`/api/offers/${offer.id}/image`);
  if (!res.ok) throw new Error("Falha ao baixar imagem");
  const blob = await res.blob();
  const ext = blob.type.includes("png") ? "png" : blob.type.includes("webp") ? "webp" : "jpg";
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `oferta-${offer.shopeeItemId}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function OfferCard({ offer }: { offer: OfferDTO }) {
  const [publishOpen, setPublishOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(offer.aiText ?? "");

  const statusMutation = useUpdateOfferStatus();
  const regenerate = useRegenerateText();
  const updateText = useUpdateOfferText();

  const text = offer.aiText ?? "";

  async function handleCopy() {
    await copyToClipboard(text);
    setCopied(true);
    toast.success("Texto copiado!");
    setTimeout(() => setCopied(false), 2000);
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
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={offer.imageUrl} alt={offer.title} loading="lazy" className="h-full w-full object-cover" />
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
          <p className="mt-1 text-xs text-muted-foreground">Encontrada em {formatDateTime(offer.createdAt)}</p>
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
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" size="sm" onClick={handleCopy} disabled={!text}>
              {copied ? <Check /> : <Copy />}
              {copied ? "Copiado" : "Copiar Texto"}
            </Button>
            <Button variant="outline" size="sm" onClick={handleDownload} disabled={downloading}>
              {downloading ? <Loader2 className="animate-spin" /> : <Download />}
              Baixar Imagem
            </Button>
          </div>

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
