"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle, Loader2, Pencil, Play, Plus, Power, PowerOff, Trash2 } from "lucide-react";
import { FilterInputs, toFilterForm, type FilterDefaults } from "@/components/dashboard/filter-inputs";
import { PageHeader } from "@/components/dashboard/page-header";
import { AiPickCard } from "@/components/settings/ai-pick-card";
import { CategoryBadge } from "@/components/offers/category-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { queryKeys, useCategories, useGarimpoSettings, useRules } from "@/hooks/use-api";
import { apiFetch } from "@/lib/fetcher";
import type { FetchRunSummary, RuleDTO } from "@/lib/types";
import { formatDateTime } from "@/lib/utils";

type FormState = {
  id?: string;
  categoryId: string;
  keyword: string;
  minDiscount: string;
  minCommission: string;
  maxResults: string;
  isActive: boolean;
};

const emptyForm = (categoryId = ""): FormState => ({
  categoryId,
  keyword: "",
  minDiscount: "",
  minCommission: "",
  maxResults: "",
  isActive: true,
});

export default function RegrasPage() {
  const rules = useRules();
  const categories = useCategories();
  const settings = useGarimpoSettings();
  const qc = useQueryClient();

  /** Valores herdados (categoria → padrão do garimpo) para uma categoria. */
  const inheritedFor = (categoryId: string): FilterDefaults | undefined => {
    const s = settings.data;
    if (!s) return undefined;
    const c = categories.data?.find((x) => x.id === categoryId);
    return {
      minDiscount: c?.minDiscount ?? s.minDiscount,
      minCommission: c?.minCommission ?? s.minCommission,
      maxResults: c?.maxResults ?? s.maxResults,
    };
  };
  const [form, setForm] = useState<FormState | null>(null);
  const [toDelete, setToDelete] = useState<RuleDTO | null>(null);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: queryKeys.rules });
    qc.invalidateQueries({ queryKey: queryKeys.categories });
  };

  const save = useMutation({
    mutationFn: (f: FormState) => {
      const body = {
        categoryId: f.categoryId,
        keyword: f.keyword,
        // Vazio = herda da categoria / padrão do garimpo.
        minDiscount: f.minDiscount,
        minCommission: f.minCommission,
        maxResults: f.maxResults,
        isActive: f.isActive,
      };
      return f.id
        ? apiFetch(`/api/rules/${f.id}`, { method: "PUT", json: body })
        : apiFetch("/api/rules", { method: "POST", json: body });
    },
    onSuccess: () => {
      toast.success("Regra salva");
      setForm(null);
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const toggle = useMutation({
    mutationFn: (r: RuleDTO) => apiFetch(`/api/rules/${r.id}`, { method: "PUT", json: { isActive: !r.isActive } }),
    onSuccess: invalidate,
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/rules/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Regra excluída");
      setToDelete(null);
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const run = useMutation({
    mutationFn: (ruleId: string) => apiFetch<FetchRunSummary>("/api/rules/run", { method: "POST", json: { ruleId } }),
    onSuccess: (s) => {
      invalidate();
      qc.invalidateQueries({ queryKey: ["offers"] });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
      if (s.errors.length) toast.error(s.errors[0].message);
      else if (s.rulesLocked) toast.info("Essa pesquisa já está rodando (busca automática). Tente em instantes.");
      else if (s.rulesRemaining)
        toast.info(`${s.created} nova(s) oferta(s). Faltou tempo para o resto: clique ▶ de novo para continuar.`);
      else
        toast.success(
          `${s.found} encontrado(s) · ${s.approved} aprovado(s) · ${s.created} novo(s) · ${s.skipped} já existente(s)`,
        );
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [bulkCategory, setBulkCategory] = useState("all");
  const [search, setSearch] = useState("");
  const term = search.trim().toLocaleLowerCase("pt-BR");
  // A lista e os botões em massa usam o mesmo filtro: só as regras visíveis são ativadas/desativadas.
  // As pesquisas do prompt não entram aqui: só rodam com a busca pelo prompt ligada.
  const manualRules = (rules.data ?? []).filter((r) => !r.fromPrompt);
  const scoped = manualRules.filter(
    (r) =>
      (bulkCategory === "all" || r.categoryId === bulkCategory) &&
      (!term || r.keyword.toLocaleLowerCase("pt-BR").includes(term)),
  );
  const activeCount = scoped.filter((r) => r.isActive).length;
  const filtered = bulkCategory !== "all" || !!term;

  const bulk = useMutation({
    mutationFn: (isActive: boolean) =>
      apiFetch<{ updated: number }>("/api/rules", {
        method: "PATCH",
        json: { isActive, ids: scoped.map((r) => r.id) },
      }),
    onSuccess: (r, isActive) => {
      invalidate();
      toast.success(`${r.updated} regra(s) ${isActive ? "ativada(s)" : "desativada(s)"}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const noCategories = categories.data && categories.data.length === 0;
  // Busca pelo prompt ligada: a tela mostra só o prompt e as pesquisas geradas por ele.
  const promptMode = !!settings.data?.aiPickEnabled && !!settings.data.aiPickPrompt.trim();
  const promptRules = (rules.data ?? []).filter((r) => r.fromPrompt);
  const manualCount = manualRules.length;

  return (
    <div>
      <PageHeader
        title={promptMode ? "Busca pelo prompt" : "Regras de busca"}
        description={
          promptMode
            ? "A busca automática e o botão \"Buscar agora\" pesquisam as promoções na Shopee a partir do prompt, e o Gemini coloca cada oferta escolhida na categoria certa."
            : "A busca automática e o botão \"Buscar agora\" usam só as regras ativas. Filtros em branco usam o padrão da categoria ou do garimpo."
        }
      >
        {!promptMode && (
          <Button onClick={() => setForm(emptyForm(categories.data?.[0]?.id))} disabled={noCategories}>
            <Plus /> Nova regra
          </Button>
        )}
      </PageHeader>

      <AiPickCard />

      {promptMode && (
        <Card>
          <div className="border-b px-4 py-3">
            <p className="font-medium">Pesquisas feitas pelo prompt</p>
            <p className="text-xs text-muted-foreground">
              Geradas pelo Gemini a partir do prompt (mudam quando você muda o prompt). Cada oferta escolhida vai para a
              categoria do produto, não para uma categoria da pesquisa.
              {manualCount > 0 && ` As ${manualCount} regras cadastradas à mão estão pausadas e voltam se você desligar a busca pelo prompt.`}
            </p>
          </div>
          {rules.isLoading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : !promptRules.length ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              Nenhuma pesquisa ainda. Salve o prompt para o Gemini gerar as pesquisas.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Pesquisa na Shopee</TableHead>
                  <TableHead>Última execução</TableHead>
                  <TableHead>Resultado</TableHead>
                  <TableHead className="text-right">Executar</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {promptRules.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">{r.keyword}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(r.lastRunAt)}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs">
                      <RuleResult rule={r} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="icon"
                        variant="ghost"
                        title="Executar agora"
                        disabled={run.isPending}
                        onClick={() => run.mutate(r.id)}
                      >
                        {run.isPending && run.variables === r.id ? <Loader2 className="animate-spin" /> : <Play />}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
      )}

      {!promptMode && !!manualRules.length && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border bg-background p-3">
          <Select value={bulkCategory} onValueChange={setBulkCategory}>
            <SelectTrigger className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as categorias</SelectItem>
              {categories.data?.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            className="w-56"
            placeholder="Buscar palavra-chave"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <span className="text-sm text-muted-foreground">
            {activeCount} de {scoped.length} ativa(s)
          </span>
          <div className="ml-auto flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={bulk.isPending || activeCount === scoped.length}
              onClick={() => bulk.mutate(true)}
            >
              {bulk.isPending && bulk.variables === true ? <Loader2 className="animate-spin" /> : <Power />}
              {filtered ? "Ativar filtradas" : "Ativar todas"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={bulk.isPending || activeCount === 0}
              onClick={() => bulk.mutate(false)}
            >
              {bulk.isPending && bulk.variables === false ? <Loader2 className="animate-spin" /> : <PowerOff />}
              {filtered ? "Desativar filtradas" : "Desativar todas"}
            </Button>
          </div>
        </div>
      )}

      {!promptMode && noCategories && (
        <p className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          Crie uma <Link href="/dashboard/categorias" className="underline">categoria</Link> antes de cadastrar regras.
        </p>
      )}

      {!promptMode && (
      <Card>
        {rules.isLoading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : !manualRules.length ? (
          <p className="py-16 text-center text-muted-foreground">Nenhuma regra cadastrada.</p>
        ) : !scoped.length ? (
          <p className="py-16 text-center text-muted-foreground">Nenhuma regra com esse filtro.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Ativa</TableHead>
                <TableHead>Palavra-chave</TableHead>
                <TableHead>Categoria</TableHead>
                <TableHead>Desc. mín.</TableHead>
                <TableHead>Comissão mín.</TableHead>
                <TableHead>Máx.</TableHead>
                <TableHead>Última execução</TableHead>
                <TableHead>Resultado</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {scoped.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Switch checked={r.isActive} onCheckedChange={() => toggle.mutate(r)} aria-label="Ativar regra" />
                  </TableCell>
                  <TableCell className="font-medium">
                    {r.keyword}
                    {r.fromPrompt && (
                      <span className="ml-2 rounded-full border px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
                        do prompt
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <CategoryBadge name={r.category.name} color={r.category.color} />
                  </TableCell>
                  <Effective own={r.minDiscount} inherited={inheritedFor(r.categoryId)?.minDiscount} suffix="%" />
                  <Effective own={r.minCommission} inherited={inheritedFor(r.categoryId)?.minCommission} suffix="%" />
                  <Effective own={r.maxResults} inherited={inheritedFor(r.categoryId)?.maxResults} />
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(r.lastRunAt)}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs">
                    <RuleResult rule={r} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    <Button
                      size="icon"
                      variant="ghost"
                      title="Executar agora"
                      disabled={run.isPending}
                      onClick={() => run.mutate(r.id)}
                    >
                      {run.isPending && run.variables === r.id ? <Loader2 className="animate-spin" /> : <Play />}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      title="Editar"
                      onClick={() =>
                        setForm({
                          id: r.id,
                          categoryId: r.categoryId,
                          keyword: r.keyword,
                          ...toFilterForm(r),
                          isActive: r.isActive,
                        })
                      }
                    >
                      <Pencil />
                    </Button>
                    <Button size="icon" variant="ghost" title="Excluir" onClick={() => setToDelete(r)}>
                      <Trash2 className="text-destructive" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      )}

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent>
          {form && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate(form);
              }}
            >
              <DialogHeader>
                <DialogTitle>{form.id ? "Editar regra" : "Nova regra"}</DialogTitle>
                <DialogDescription>Parâmetros usados na busca da API de Afiliados.</DialogDescription>
              </DialogHeader>

              <div className="space-y-2">
                <Label>Categoria</Label>
                <Select value={form.categoryId} onValueChange={(v) => setForm({ ...form, categoryId: v })}>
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

              <div className="space-y-2">
                <Label htmlFor="keyword">Palavra-chave</Label>
                <Input
                  id="keyword"
                  required
                  maxLength={120}
                  placeholder="Ex.: fone bluetooth"
                  value={form.keyword}
                  onChange={(e) => setForm({ ...form, keyword: e.target.value })}
                />
              </div>

              <FilterInputs
                value={form}
                onChange={(v) => setForm({ ...form, ...v })}
                inherited={inheritedFor(form.categoryId)}
                inheritedFrom="da categoria ou o padrão do garimpo (Configurações)"
              />

              <div className="flex items-center gap-3">
                <Switch
                  id="isActive"
                  checked={form.isActive}
                  onCheckedChange={(v) => setForm({ ...form, isActive: v })}
                />
                <Label htmlFor="isActive">Regra ativa (incluída no cron)</Label>
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setForm(null)}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={save.isPending || !form.categoryId}>
                  {save.isPending && <Loader2 className="animate-spin" />}
                  Salvar
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Excluir regra?</DialogTitle>
            <DialogDescription>
              A regra &quot;{toDelete?.keyword}&quot; será excluída. As ofertas já encontradas continuam salvas.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setToDelete(null)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => toDelete && remove.mutate(toDelete.id)}
            >
              {remove.isPending && <Loader2 className="animate-spin" />}
              Excluir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Situação da última execução de uma pesquisa. */
function RuleResult({ rule: r }: { rule: RuleDTO }) {
  if (r.lockedUntil && new Date(r.lockedUntil).getTime() > Date.now()) {
    return (
      <span className="inline-flex items-center gap-1 text-blue-700">
        <Loader2 className="h-3 w-3 animate-spin" /> rodando
      </span>
    );
  }
  if (r.lastStatus === "ERROR") {
    return (
      <span className="inline-flex items-center gap-1 text-destructive" title={r.lastError ?? ""}>
        <AlertCircle className="h-3 w-3" /> erro
      </span>
    );
  }
  if (r.lastStatus) {
    return (
      <span className="text-muted-foreground" title={`${r.lastDurationMs ?? 0} ms`}>
        {r.lastFound ?? 0} achados · {r.lastImported ?? 0} novos
      </span>
    );
  }
  return <span className="text-muted-foreground">—</span>;
}

/** Valor efetivo do filtro; quando herdado, aparece mais claro com a indicação "padrão". */
function Effective({ own, inherited, suffix = "" }: { own: number | null; inherited?: number; suffix?: string }) {
  if (own != null) return <TableCell>{own}{suffix}</TableCell>;
  return (
    <TableCell className="text-muted-foreground" title="Herdado da categoria ou do padrão do garimpo">
      {inherited ?? "—"}
      {inherited != null && suffix} <span className="text-[10px]">padrão</span>
    </TableCell>
  );
}
