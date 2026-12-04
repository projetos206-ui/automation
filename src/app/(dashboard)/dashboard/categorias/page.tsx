"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { FilterInputs, toFilterForm, type FilterValues } from "@/components/dashboard/filter-inputs";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { queryKeys, useCategories, useGarimpoSettings } from "@/hooks/use-api";
import { apiFetch } from "@/lib/fetcher";
import type { CategoryDTO } from "@/lib/types";
import { cn } from "@/lib/utils";

const SWATCHES = ["#ee4d2d", "#f59e0b", "#16a34a", "#0d9488", "#2563eb", "#7c3aed", "#db2777", "#475569"];

type FormState = { id?: string; name: string; color: string } & FilterValues;
const emptyFilters: FilterValues = { minDiscount: "", minCommission: "", maxResults: "" };

export default function CategoriasPage() {
  const { data, isLoading } = useCategories();
  const settings = useGarimpoSettings();
  const qc = useQueryClient();
  const [form, setForm] = useState<FormState | null>(null);
  const [toDelete, setToDelete] = useState<CategoryDTO | null>(null);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: queryKeys.categories });
    qc.invalidateQueries({ queryKey: queryKeys.rules });
    qc.invalidateQueries({ queryKey: ["offers"] });
    qc.invalidateQueries({ queryKey: queryKeys.stats });
  };

  const save = useMutation({
    mutationFn: ({ id, ...f }: FormState) => {
      // Filtros vazios = usa o padrão do garimpo.
      const json = { name: f.name, color: f.color, minDiscount: f.minDiscount, minCommission: f.minCommission, maxResults: f.maxResults };
      return id
        ? apiFetch(`/api/categories/${id}`, { method: "PUT", json })
        : apiFetch("/api/categories", { method: "POST", json });
    },
    onSuccess: () => {
      toast.success("Categoria salva");
      setForm(null);
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/categories/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Categoria excluída");
      setToDelete(null);
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div>
      <PageHeader title="Categorias" description="Organize as ofertas por categoria e cor">
        <Button onClick={() => setForm({ name: "", color: SWATCHES[0], ...emptyFilters })}>
          <Plus /> Nova categoria
        </Button>
      </PageHeader>

      <Card>
        {isLoading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : !data?.length ? (
          <p className="py-16 text-center text-muted-foreground">Nenhuma categoria cadastrada.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Categoria</TableHead>
                <TableHead>Cor</TableHead>
                <TableHead>Filtros</TableHead>
                <TableHead>Regras</TableHead>
                <TableHead>Ofertas</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>
                    <CategoryBadge name={c.name} color={c.color} />
                  </TableCell>
                  <TableCell className="font-mono text-xs">{c.color}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                    {c.minDiscount == null && c.minCommission == null && c.maxResults == null
                      ? "padrão"
                      : `desc. ${c.minDiscount ?? "padrão"}${c.minDiscount != null ? "%" : ""} · com. ${c.minCommission ?? "padrão"}${c.minCommission != null ? "%" : ""} · máx. ${c.maxResults ?? "padrão"}`}
                  </TableCell>
                  <TableCell>{c._count?.rules ?? 0}</TableCell>
                  <TableCell>{c._count?.offers ?? 0}</TableCell>
                  <TableCell className="text-right">
                    <Button size="icon" variant="ghost" title="Editar" onClick={() => setForm({ id: c.id, name: c.name, color: c.color, ...toFilterForm(c) })}>
                      <Pencil />
                    </Button>
                    <Button size="icon" variant="ghost" title="Excluir" onClick={() => setToDelete(c)}>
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
                <DialogTitle>{form.id ? "Editar categoria" : "Nova categoria"}</DialogTitle>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor="name">Nome</Label>
                <Input
                  id="name"
                  required
                  maxLength={60}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="color">Cor</Label>
                <div className="flex flex-wrap items-center gap-2">
                  {SWATCHES.map((s) => (
                    <button
                      key={s}
                      type="button"
                      aria-label={s}
                      onClick={() => setForm({ ...form, color: s })}
                      className={cn(
                        "h-8 w-8 rounded-full border-2 transition-transform hover:scale-110",
                        form.color.toLowerCase() === s ? "border-foreground" : "border-transparent",
                      )}
                      style={{ backgroundColor: s }}
                    />
                  ))}
                  <input
                    id="color"
                    type="color"
                    value={form.color}
                    onChange={(e) => setForm({ ...form, color: e.target.value })}
                    className="h-8 w-12 cursor-pointer rounded border bg-transparent"
                    title="Cor personalizada"
                  />
                </div>
                <div className="pt-2">
                  <CategoryBadge name={form.name || "Prévia"} color={form.color} />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Filtros do garimpo para esta categoria</Label>
                <FilterInputs
                  value={form}
                  onChange={(v) => setForm({ ...form, ...v })}
                  inherited={settings.data}
                  inheritedFrom="padrão do garimpo (Configurações); cada palavra-chave ainda pode ter o seu"
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setForm(null)}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={save.isPending}>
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
            <DialogTitle>Excluir categoria?</DialogTitle>
            <DialogDescription>
              &quot;{toDelete?.name}&quot; será excluída junto com {toDelete?._count?.rules ?? 0} regra(s) e{" "}
              {toDelete?._count?.offers ?? 0} oferta(s). Esta ação não pode ser desfeita.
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
