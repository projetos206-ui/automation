"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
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
import { cn } from "@/lib/utils";

const PRESETS = ["WhatsApp", "Telegram", "Instagram", "Facebook", "X (Twitter)", "TikTok"];
/** Página de postagem do TikTok (TikTok Studio). Não há API para preencher o post: é só um atalho. */
export const TIKTOK_UPLOAD_URL = "https://www.tiktok.com/tiktokstudio/upload";
const STORAGE_KEY = "last-published-where";

export function PublishDialog({
  open,
  onOpenChange,
  onConfirm,
  loading,
  offerTitle,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (where: string) => void;
  loading?: boolean;
  offerTitle?: string;
}) {
  const [where, setWhere] = useState("");

  useEffect(() => {
    if (open) {
      try {
        setWhere(localStorage.getItem(STORAGE_KEY) ?? "");
      } catch {
        setWhere("");
      }
    }
  }, [open]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = where.trim();
    if (!value) return;
    try {
      localStorage.setItem(STORAGE_KEY, value);
    } catch {}
    onConfirm(value);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Onde publicou?</DialogTitle>
            {offerTitle && <DialogDescription className="line-clamp-2">{offerTitle}</DialogDescription>}
          </DialogHeader>

          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                type="button"
                key={p}
                onClick={() => setWhere(p)}
                className={cn(
                  "rounded-full border px-3 py-1 text-sm transition-colors",
                  where === p ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
                )}
              >
                {p}
              </button>
            ))}
          </div>

          {where.toLowerCase().startsWith("tiktok") && (
            <a
              href={TIKTOK_UPLOAD_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            >
              <ExternalLink className="h-4 w-4" />
              Abrir TikTok para postar
            </a>
          )}

          <div className="space-y-2">
            <Label htmlFor="where">Canal / grupo</Label>
            <Input
              id="where"
              autoFocus
              placeholder="Ex.: WhatsApp - Grupo Ofertas 1"
              value={where}
              maxLength={120}
              onChange={(e) => setWhere(e.target.value)}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!where.trim() || loading}>
              {loading && <Loader2 className="animate-spin" />}
              Marcar como publicado
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
