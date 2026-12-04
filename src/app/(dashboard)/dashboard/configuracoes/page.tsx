"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { BookmarkletCard } from "@/components/settings/bookmarklet-card";
import { GarimpoCard } from "@/components/settings/garimpo-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/fetcher";
import { formatDateTime } from "@/lib/utils";

type CredStatus = { source: "db" | "env" | "none"; appIdMasked: string | null; updatedAt: string | null };

const sourceLabel: Record<CredStatus["source"], string> = {
  db: "Salvas no banco (criptografadas com AES-256-GCM)",
  env: "Usando variáveis de ambiente SHOPEE_APP_ID / SHOPEE_SECRET_KEY",
  none: "Não configuradas",
};

export default function ConfiguracoesPage() {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ["settings", "shopee"],
    queryFn: () => apiFetch<CredStatus>("/api/settings/shopee"),
  });
  const [appId, setAppId] = useState("");
  const [secretKey, setSecretKey] = useState("");

  const save = useMutation({
    mutationFn: () => apiFetch("/api/settings/shopee", { method: "PUT", json: { appId, secretKey } }),
    onSuccess: () => {
      toast.success("Credenciais salvas com criptografia");
      setAppId("");
      setSecretKey("");
      qc.invalidateQueries({ queryKey: ["settings", "shopee"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const clear = useMutation({
    mutationFn: () => apiFetch("/api/settings/shopee", { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Credenciais removidas do banco");
      qc.invalidateQueries({ queryKey: ["settings", "shopee"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Configurações" description="Integração com a API de Afiliados da Shopee e garimpo automático" />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5" /> Credenciais Shopee Affiliate
          </CardTitle>
          <CardDescription>
            Credenciais salvas aqui têm prioridade sobre as variáveis de ambiente. A Secret Key nunca é exibida de
            volta.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-start gap-3 rounded-md border bg-muted/50 p-3 text-sm">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-green-600" />
            {status.isLoading ? (
              <span>Carregando…</span>
            ) : status.data ? (
              <div>
                <p className="font-medium">{sourceLabel[status.data.source]}</p>
                {status.data.appIdMasked && (
                  <p className="text-muted-foreground">App ID: {status.data.appIdMasked}</p>
                )}
                {status.data.updatedAt && (
                  <p className="text-muted-foreground">Atualizado em {formatDateTime(status.data.updatedAt)}</p>
                )}
              </div>
            ) : (
              <span className="text-destructive">{status.error?.message}</span>
            )}
          </div>

          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="appId">App ID</Label>
              <Input id="appId" required autoComplete="off" value={appId} onChange={(e) => setAppId(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="secretKey">Secret Key</Label>
              <Input
                id="secretKey"
                type="password"
                required
                autoComplete="new-password"
                value={secretKey}
                onChange={(e) => setSecretKey(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={save.isPending}>
                {save.isPending && <Loader2 className="animate-spin" />}
                Salvar credenciais
              </Button>
              {status.data?.source === "db" && (
                <Button type="button" variant="outline" disabled={clear.isPending} onClick={() => clear.mutate()}>
                  Remover do banco
                </Button>
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      <GarimpoCard />
      <BookmarkletCard />
    </div>
  );
}
