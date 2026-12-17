"use client";

import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Pickaxe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { queryKeys, useGarimpoSettings } from "@/hooks/use-api";
import { apiFetch } from "@/lib/fetcher";
import type { GarimpoSettingsDTO } from "@/lib/types";

type NumKey = Exclude<keyof GarimpoSettingsDTO, "unknownCommission" | "sortType" | "aiPickEnabled" | "aiPickPrompt" | "promptKeywords" | "promptError">;


const FIELDS: { key: NumKey; label: string; hint: string; step?: string }[] = [
  { key: "minDiscount", label: "Desconto mínimo (%)", hint: "Padrão para regras e categorias sem valor próprio" },
  { key: "minCommission", label: "Comissão mínima (%)", hint: "Idem", step: "0.1" },
  { key: "maxResults", label: "Produtos novos por pesquisa", hint: "Máximo importado por palavra-chave" },
  { key: "maxPages", label: "Páginas por pesquisa", hint: "50 itens cada; a 2ª só é pedida se faltar produto" },
  { key: "concurrency", label: "Workers simultâneos", hint: "Pesquisas em paralelo (1 a 4)" },
  { key: "cacheMinutes", label: "Cache (minutos)", hint: "Reaproveita a mesma busca feita há pouco; 0 desliga" },
  { key: "maxAttempts", label: "Tentativas por chamada", hint: "Em erro temporário da API" },
];

/** Opções documentadas de productOfferV2.sortType (mesmas já usadas pelo cliente da Shopee). */
const SORTS = [
  { value: "2", label: "Mais vendidos" },
  { value: "1", label: "Relevância" },
  { value: "5", label: "Maior comissão" },
  { value: "4", label: "Menor preço" },
  { value: "3", label: "Maior preço" },
];

export function GarimpoCard() {
  const settings = useGarimpoSettings();
  const qc = useQueryClient();
  const [form, setForm] = useState<GarimpoSettingsDTO | null>(null);
  useEffect(() => {
    if (settings.data) setForm(settings.data);
  }, [settings.data]);

  const save = useMutation({
    mutationFn: (data: GarimpoSettingsDTO) =>
      apiFetch<GarimpoSettingsDTO>("/api/settings/garimpo", { method: "PUT", json: data }),
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.garimpo, data);
      toast.success("Configuração do garimpo salva");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Pickaxe className="h-5 w-5" /> Garimpo automático
        </CardTitle>
        <CardDescription>
          Padrões usados por todas as pesquisas. Cada categoria e cada palavra-chave pode ter valores próprios; o mais
          específico vale. Os resultados são ordenados por maior desconto.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {!form ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate(form);
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FIELDS.map((f) => (
                <div key={f.key} className="space-y-1">
                  <Label htmlFor={f.key}>{f.label}</Label>
                  <Input
                    id={f.key}
                    type="number"
                    step={f.step ?? "1"}
                    min={0}
                    value={form[f.key]}
                    onChange={(e) => setForm({ ...form, [f.key]: Number(e.target.value) })}
                  />
                  <p className="text-xs text-muted-foreground">{f.hint}</p>
                </div>
              ))}
              <div className="space-y-1">
                <Label>Ordem da busca na Shopee</Label>
                <Select value={String(form.sortType)} onValueChange={(v) => setForm({ ...form, sortType: Number(v) })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SORTS.map((s) => (
                      <SelectItem key={s.value} value={s.value}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">A API não ordena por desconto; isso é feito depois.</p>
              </div>
              <div className="space-y-1">
                <Label>Comissão não informada</Label>
                <Select
                  value={form.unknownCommission}
                  onValueChange={(v) => setForm({ ...form, unknownCommission: v as "APPROVE" | "REJECT" })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="APPROVE">Aprovar (registrar como desconhecida)</SelectItem>
                    <SelectItem value="REJECT">Descartar</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <p className="text-sm text-muted-foreground">
              O critério para o Gemini escolher as melhores ofertas fica na tela de Regras de busca.
            </p>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" />}
              Salvar
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
