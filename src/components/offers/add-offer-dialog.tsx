"use client";

import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, ImageOff, Loader2, Sparkles, Video } from "lucide-react";
import type { BookmarkletPrefill } from "@/lib/bookmarklet";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useCategories } from "@/hooks/use-api";
import { apiFetch } from "@/lib/fetcher";
import type { OfferDTO } from "@/lib/types";
import { cn, formatBRL } from "@/lib/utils";

type Form = {
  categoryId: string;
  affiliateLink: string;
  title: string;
  price: string;
  originalPrice: string;
  imageUrl: string;
  /** mp4 do produto (Shorts/Reels); vazio = sem vídeo. */
  videoUrl: string;
  productUrl: string;
  generateText: boolean;
  aiText: string;
  /** "none" | horas ("6", "24", "72") | "custom" */
  expiresMode: string;
  expiresCustom: string;
};

const EXPIRY_OPTIONS = [
  { value: "none", label: "Sem prazo" },
  { value: "6", label: "6 horas" },
  { value: "24", label: "24 horas" },
  { value: "72", label: "3 dias" },
  { value: "custom", label: "Data e hora" },
];

function computeExpiresAt(f: Form): string | undefined {
  if (f.expiresMode === "none") return undefined;
  if (f.expiresMode === "custom") return f.expiresCustom ? new Date(f.expiresCustom).toISOString() : undefined;
  return new Date(Date.now() + Number(f.expiresMode) * 3600_000).toISOString();
}

const empty = (categoryId = ""): Form => ({
  categoryId,
  affiliateLink: "",
  title: "",
  price: "",
  originalPrice: "",
  imageUrl: "",
  videoUrl: "",
  productUrl: "",
  generateText: true,
  aiText: "",
  expiresMode: "none",
  expiresCustom: "",
});

const CUSTOM_LINK_URL = "https://affiliate.shopee.com.br/offer/custom_link";

/** "49.9" (JSON-LD) → "49,90"; valores já em formato BR ficam como estão. */
function toBRInput(v?: string) {
  if (!v) return "";
  return /^\d+(\.\d+)?$/.test(v) ? Number(v).toFixed(2).replace(".", ",") : v;
}

/** Aceita "1.299,90", "1299,90" ou "1299.90". */
function parseBRL(value: string): number | undefined {
  const v = value.trim().replace(/[R$\s]/g, "");
  if (!v) return undefined;
  const normalized = v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : NaN;
}

export function AddOfferDialog({
  open,
  onOpenChange,
  prefill,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  prefill?: BookmarkletPrefill | null;
}) {
  const categories = useCategories();
  const qc = useQueryClient();
  const [form, setForm] = useState<Form>(empty());
  const [imgError, setImgError] = useState(false);
  const [addAnother, setAddAnother] = useState(false);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  const price = parseBRL(form.price);
  const originalPrice = parseBRL(form.originalPrice);
  const discount =
    price && originalPrice && originalPrice > price ? Math.round((1 - price / originalPrice) * 100) : null;

  const create = useMutation({
    mutationFn: () =>
      apiFetch<{ offer: OfferDTO; usedFallback: boolean; videoAttached?: boolean; videosReplaced?: number }>("/api/offers", {
        method: "POST",
        json: {
          categoryId: form.categoryId,
          affiliateLink: form.affiliateLink,
          title: form.title,
          price,
          originalPrice,
          imageUrl: form.imageUrl,
          videoUrl: form.videoUrl || undefined,
          productUrl: form.productUrl || undefined,
          expiresAt: computeExpiresAt(form),
          generateText: form.generateText,
          aiText: form.generateText ? undefined : form.aiText,
        },
      }),
    onSuccess: ({ usedFallback, videoAttached, videosReplaced }) => {
      qc.invalidateQueries({ queryKey: ["offers"] });
      qc.invalidateQueries({ queryKey: ["stats"] });
      qc.invalidateQueries({ queryKey: ["categories"] });
      if (videoAttached) toast.success("Produto já estava cadastrado: o vídeo foi adicionado à oferta existente");
      else if (usedFallback) toast.warning("Oferta salva com texto padrão (Gemini indisponível). Você pode regenerar depois.");
      else toast.success("Oferta adicionada aos pendentes");
      if (videosReplaced)
        toast.info("Um vídeo por categoria: o vídeo anterior desta categoria foi substituído por este");
      if (addAnother) {
        setForm(empty(form.categoryId));
        setImgError(false);
      } else {
        onOpenChange(false);
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Limpa o formulário a cada abertura (mantendo a última categoria) e aplica os dados do favorito.
  useEffect(() => {
    if (!open) return;
    setForm((f) => ({
      ...empty(f.categoryId || categories.data?.[0]?.id),
      ...(prefill && {
        title: prefill.title ?? "",
        price: toBRInput(prefill.price),
        originalPrice: toBRInput(prefill.originalPrice),
        imageUrl: prefill.imageUrl ?? "",
        videoUrl: prefill.videoUrl ?? "",
        productUrl: prefill.productUrl ?? "",
      }),
    }));
    setImgError(false);
  }, [open, categories.data, prefill]);

  async function copyProductUrl() {
    try {
      await navigator.clipboard.writeText(form.productUrl);
      toast.success("URL do produto copiada");
    } catch {
      toast.error("Não foi possível copiar");
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (price === undefined || Number.isNaN(price)) return toast.error("Preço inválido");
    if (Number.isNaN(originalPrice)) return toast.error("Preço original inválido");
    create.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Adicionar oferta manual</DialogTitle>
            <DialogDescription>
              Cole o link do produto na Shopee: o link de afiliado é gerado automaticamente pela API ao salvar.
            </DialogDescription>
          </DialogHeader>

          {form.productUrl && (
            <div className="space-y-2 rounded-md border border-primary/40 bg-primary/5 p-3 text-sm">
              <p className="font-medium">Dados trazidos da Shopee.</p>
              <p className="text-muted-foreground">
                Confira título e preços e salve: o link de afiliado será gerado automaticamente. Se a API falhar, gere
                no{" "}
                <a href={CUSTOM_LINK_URL} target="_blank" rel="noopener noreferrer" className="text-primary underline">
                  Link personalizado
                </a>{" "}
                do portal e cole abaixo.
              </p>
              <Button type="button" size="sm" variant="outline" onClick={copyProductUrl}>
                <Copy /> Copiar URL do produto
              </Button>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label>Categoria</Label>
                <Select value={form.categoryId} onValueChange={(v) => set("categoryId", v)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.data?.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="link">
                  {form.productUrl ? "Link de afiliado (opcional)" : "Link do produto ou de afiliado"}
                </Label>
                <Input
                  id="link"
                  required={!form.productUrl}
                  type="url"
                  placeholder={form.productUrl ? "Gerado automaticamente" : "https://shopee.com.br/... ou https://s.shopee.com.br/..."}
                  value={form.affiliateLink}
                  onChange={(e) => set("affiliateLink", e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Link normal do produto é convertido em link de afiliado (s.shopee.com.br) ao salvar.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="title">Título do produto</Label>
                <Input
                  id="title"
                  required
                  maxLength={300}
                  placeholder="Fone de Ouvido Bluetooth TWS..."
                  value={form.title}
                  onChange={(e) => set("title", e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="price">Preço atual (R$)</Label>
                  <Input
                    id="price"
                    required
                    inputMode="decimal"
                    placeholder="49,90"
                    value={form.price}
                    onChange={(e) => set("price", e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="originalPrice">Preço original (opcional)</Label>
                  <Input
                    id="originalPrice"
                    inputMode="decimal"
                    placeholder="99,90"
                    value={form.originalPrice}
                    onChange={(e) => set("originalPrice", e.target.value)}
                  />
                </div>
              </div>
              {discount !== null && (
                <p className="text-sm">
                  Desconto calculado: <span className="font-semibold text-primary">{discount}% OFF</span> (
                  {formatBRL(price)} em vez de {formatBRL(originalPrice)})
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Imagem</Label>
              <div className="flex aspect-square items-center justify-center overflow-hidden rounded-md border bg-muted">
                {form.imageUrl && !imgError ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={form.imageUrl}
                    alt="Prévia"
                    className="h-full w-full object-cover"
                    onError={() => setImgError(true)}
                  />
                ) : (
                  <ImageOff className="h-8 w-8 text-muted-foreground" />
                )}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="imageUrl">URL da imagem</Label>
            <Input
              id="imageUrl"
              required
              type="url"
              placeholder="https://down-br.img.susercontent.com/file/..."
              value={form.imageUrl}
              onChange={(e) => {
                set("imageUrl", e.target.value);
                setImgError(false);
              }}
            />
            <p className="text-xs text-muted-foreground">
              Na página do produto, clique com o botão direito na foto e escolha &quot;Copiar endereço da imagem&quot;.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="videoUrl" className="flex items-center gap-1.5">
              <Video className="h-4 w-4" /> Vídeo do produto (opcional, para Shorts/Reels)
            </Label>
            {form.videoUrl ? (
              <div className="flex gap-3">
                <video
                  src={form.videoUrl}
                  controls
                  muted
                  preload="metadata"
                  className="h-40 w-24 shrink-0 rounded-md border bg-black object-contain"
                />
                <div className="flex-1 space-y-1.5">
                  <Input
                    id="videoUrl"
                    type="url"
                    value={form.videoUrl}
                    onChange={(e) => set("videoUrl", e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Vídeo encontrado na página da Shopee. Confira a prévia; apague o campo para salvar sem vídeo.
                  </p>
                </div>
              </div>
            ) : (
              <>
                <Input
                  id="videoUrl"
                  type="url"
                  placeholder="Sem vídeo"
                  value={form.videoUrl}
                  onChange={(e) => set("videoUrl", e.target.value)}
                />
                {form.productUrl && (
                  <p className="text-xs text-muted-foreground">
                    Nenhum vídeo encontrado na página. Se o produto tiver vídeo, dê play nele na Shopee e clique no
                    favorito de novo.
                  </p>
                )}
              </>
            )}
          </div>

          <div className="space-y-2">
            <Label>Oferta termina em</Label>
            <div className="flex flex-wrap gap-2">
              {EXPIRY_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => set("expiresMode", o.value)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-sm transition-colors",
                    form.expiresMode === o.value ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
            {form.expiresMode === "custom" && (
              <Input
                type="datetime-local"
                required
                value={form.expiresCustom}
                onChange={(e) => set("expiresCustom", e.target.value)}
                className="max-w-xs"
              />
            )}
            <p className="text-xs text-muted-foreground">
              Quando o prazo acabar, a oferta pendente é excluída sozinha. Com &quot;Sem prazo&quot;, o app verifica pela
              API se o desconto continua.
            </p>
          </div>

          <div className="space-y-2 rounded-md border p-3">
            <div className="flex items-center gap-3">
              <Switch id="gen" checked={form.generateText} onCheckedChange={(v) => set("generateText", v)} />
              <Label htmlFor="gen" className="flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-primary" /> Gerar texto com IA (Gemini)
              </Label>
            </div>
            {!form.generateText && (
              <Textarea
                rows={6}
                maxLength={1000}
                placeholder="Escreva o texto da divulgação, com o link..."
                value={form.aiText}
                onChange={(e) => set("aiText", e.target.value)}
              />
            )}
            {form.generateText && (
              <p className="text-xs text-muted-foreground">
                Sem a chave do Gemini, a oferta é salva com um texto padrão que você pode editar ou regenerar depois.
              </p>
            )}
          </div>

          <DialogFooter className="items-center sm:justify-between">
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input type="checkbox" checked={addAnother} onChange={(e) => setAddAnother(e.target.checked)} />
              Adicionar outra depois de salvar
            </label>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={create.isPending || !form.categoryId}>
                {create.isPending && <Loader2 className="animate-spin" />}
                Salvar oferta
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
