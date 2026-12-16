"use client";

import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { queryKeys, useGarimpoSettings } from "@/hooks/use-api";
import { apiFetch } from "@/lib/fetcher";
import type { GarimpoSettingsDTO } from "@/lib/types";

const AI_PICK_EXAMPLE =
  "Priorize produtos úteis para casa e cozinha, de marcas conhecidas e com muitas vendas. " +
  "Evite capinhas, peças de reposição e itens muito parecidos entre si.";

/** Critério da curadoria pelo Gemini (salvo junto com a configuração do garimpo). */
export function AiPickCard() {
  const settings = useGarimpoSettings();
  const qc = useQueryClient();
  const [enabled, setEnabled] = useState(false);
  const [prompt, setPrompt] = useState("");
  useEffect(() => {
    if (!settings.data) return;
    setEnabled(settings.data.aiPickEnabled);
    setPrompt(settings.data.aiPickPrompt);
  }, [settings.data]);

  const save = useMutation({
    mutationFn: () =>
      apiFetch<GarimpoSettingsDTO>("/api/settings/garimpo", {
        method: "PUT",
        json: { ...settings.data!, aiPickEnabled: enabled, aiPickPrompt: prompt },
      }),
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.garimpo, data);
      toast.success(data.aiPickEnabled ? "Gemini vai escolher as melhores ofertas" : "Critério salvo (Gemini desligado)");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const dirty = !!settings.data && (enabled !== settings.data.aiPickEnabled || prompt !== settings.data.aiPickPrompt);

  return (
    <Card className="mb-6">
      <CardContent className="space-y-3 pt-6">
        {settings.isError ? (
          <p className="text-sm text-destructive">{settings.error.message}</p>
        ) : !settings.data ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <Label htmlFor="aiPickEnabled" className="flex items-center gap-2 text-base">
                  <Sparkles className="h-4 w-4" /> Gemini escolhe as melhores ofertas
                </Label>
                <p className="text-sm text-muted-foreground">
                  As regras abaixo buscam os produtos e aplicam os filtros. Com isto ligado, o Gemini lê os produtos novos
                  de cada pesquisa e escolhe, seguindo o seu critério, quais entram (até o máximo da regra). Se ele falhar,
                  entram os de maior desconto.
                </p>
              </div>
              <Switch id="aiPickEnabled" checked={enabled} onCheckedChange={setEnabled} />
            </div>
            <Textarea
              id="aiPickPrompt"
              aria-label="Critério para o Gemini"
              rows={3}
              maxLength={2000}
              placeholder={AI_PICK_EXAMPLE}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                Diga o que é uma boa oferta para o seu público. Vale para todas as regras.
              </p>
              <Button type="submit" size="sm" disabled={!dirty || save.isPending}>
                {save.isPending && <Loader2 className="animate-spin" />}
                Salvar critério
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
