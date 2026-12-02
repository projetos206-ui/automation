"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Pencil, Play, Plus, Power, PowerOff, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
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
import { queryKeys, useCategories, useRules } from "@/hooks/use-api";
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
  minDiscount: "20",
  minCommission: "0",
  maxResults: "20",
  isActive: true,
});

export default function RegrasPage() {
  const rules = useRules();
  const categories = useCategories();
  const qc = useQueryClient();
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
        minDiscount: Number(f.minDiscount || 0),
        minCommission: Number(f.minCommission || 0),
        maxResults: Number(f.maxResults || 20),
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
      else if (s.rulesRemaining)
        toast.info(`${s.created} nova(s) oferta(s). Faltou tempo para o resto: clique ▶ de novo para continuar.`);
      else toast.success(`${s.created} nova(s) oferta(s) · ${s.skipped} já existente(s)`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [bulkCategory, setBulkCategory] = useState("all");
  const bulk = useMutation({
    mutationFn: (isActive: boolean) =>
      apiFetch<{ updated: number }>("/api/rules", {
        method: "PATCH",
        json: { isActive, categoryId: bulkCategory === "all" ? undefined : bulkCategory },
      }),
    onSuccess: (r, isActive) => {
      invalidate();
      toast.success(`${r.updated} regra(s) ${isActive ? "ativada(s)" : "desativada(s)"}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const scoped = (rules.data ?? []).filter((r) => bulkCategory === "all" || r.categoryId === bulkCategory);
  const activeCount = scoped.filter((r) => r.isActive).length;

  const noCategories = categories.data && categories.data.length === 0;

  return (
    <div>
      <PageHeader
        title="Regras de busca"
        description="A busca automática (cron) e o botão &quot;Buscar agora&quot; usam só as regras ativas."
      >
        <Button onClick={() => setForm(emptyForm(categories.data?.[0]?.id))} disabled={noCategories}>
          <Plus /> Nova regra
        </Button>
      </PageHeader>

      {!!rules.data?.length && (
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
              Ativar todas
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={bulk.isPending || activeCount === 0}
              onClick={() => bulk.mutate(false)}
            >
              {bulk.isPending && bulk.variables === false ? <Loader2 className="animate-spin" /> : <PowerOff />}
              Desativar todas
            </Button>
          </div>
        </div>
      )}

      {noCategories && (
        <p className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          Crie uma <Link href="/dashboard/categorias" className="underline">categoria</Link> antes de cadastrar regras.
        </p>
      )}

      <Card>
        {rules.isLoading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : !rules.data?.length ? (
          <p className="py-16 text-center text-muted-foreground">Nenhuma regra cadastrada.</p>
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
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.data.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Switch checked={r.isActive} onCheckedChange={() => toggle.mutate(r)} aria-label="Ativar regra" />
                  </TableCell>
                  <TableCell className="font-medium">{r.keyword}</TableCell>
                  <TableCell>
                    <CategoryBadge name={r.category.name} color={r.category.color} />
                  </TableCell>
                  <TableCell>{r.minDiscount}%</TableCell>
                  <TableCell>{r.minCommission}%</TableCell>
                  <TableCell>{r.maxResults}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(r.lastRunAt)}</TableCell>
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
                          minDiscount: String(r.minDiscount),
                          minCommission: String(r.minCommission),
                          maxResults: String(r.maxResults),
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

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="minDiscount">Desc. mín. (%)</Label>
                  <Input
                    id="minDiscount"
                    type="number"
                    min={0}
                    max={100}
                    value={form.minDiscount}
                    onChange={(e) => setForm({ ...form, minDiscount: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="minCommission">Comissão mín. (%)</Label>
                  <Input
                    id="minCommission"
                    type="number"
                    min={0}
                    max={100}
                    step="0.1"
                    value={form.minCommission}
                    onChange={(e) => setForm({ ...form, minCommission: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="maxResults">Máx. resultados</Label>
                  <Input
                    id="maxResults"
                    type="number"
                    min={1}
                    max={100}
                    value={form.maxResults}
                    onChange={(e) => setForm({ ...form, maxResults: e.target.value })}
                  />
                </div>
              </div>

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
