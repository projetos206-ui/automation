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
  "Quero produtos úteis para casa e cozinha, eletrônicos baratos e itens de beleza, de marcas conhecidas " +
  "e com muitas vendas. Evite capinhas, peças de reposição e itens muito parecidos entre si.";

/** Prompt da busca pelo Gemini (salvo junto com a configuração do garimpo). */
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
      qc.invalidateQueries({ queryKey: queryKeys.rules });
      if (data.promptError) toast.error(`Prompt salvo, mas o Gemini não gerou as buscas: ${data.promptError}`);
      else if (data.aiPickEnabled) toast.success(`Busca pelo prompt ligada: ${data.promptKeywords?.length ?? 0} busca(s)`);
      else toast.success("Prompt salvo (busca pelo prompt desligada; valem as regras)");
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
                  <Sparkles className="h-4 w-4" /> Buscar pelo prompt
                </Label>
                <p className="text-sm text-muted-foreground">
                  Com isto ligado, a busca é feita só pelo prompt: o Gemini transforma o texto em pesquisas na Shopee,
                  escolhe os melhores produtos e coloca cada um na categoria certa (sem categoria específica, vai para
                  &quot;Geral&quot;). As regras cadastradas à mão ficam pausadas. Desligado, valem as regras abaixo.
                </p>
              </div>
              <Switch id="aiPickEnabled" checked={enabled} onCheckedChange={setEnabled} />
            </div>
            <Textarea
              id="aiPickPrompt"
              aria-label="Prompt da busca"
              rows={3}
              maxLength={2000}
              placeholder={AI_PICK_EXAMPLE}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                Diga o que procurar e o que é uma boa oferta para o seu público. Os filtros de desconto e comissão
                continuam valendo.
              </p>
              <Button type="submit" size="sm" disabled={!dirty || save.isPending}>
                {save.isPending && <Loader2 className="animate-spin" />}
                {save.isPending ? "Gerando buscas..." : "Salvar prompt"}
              </Button>
            </div>
            {settings.data.aiPickEnabled && !!settings.data.promptKeywords?.length && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-muted-foreground">Buscas geradas:</span>
                {settings.data.promptKeywords.map((k) => (
                  <span key={k} className="rounded-full border bg-muted px-2 py-0.5">
                    {k}
                  </span>
                ))}
              </div>
            )}
          </form>
        )}
      </CardContent>
    </Card>
  );
}
