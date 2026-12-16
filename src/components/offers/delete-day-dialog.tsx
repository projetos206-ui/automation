"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiFetch, toQueryString } from "@/lib/fetcher";
import type { OfferFilters } from "@/hooks/use-api";

/** Confirma e exclui as ofertas (não publicadas) de um dia, com os filtros da lista. */
export function DeleteDayDialog({
  day,
  label,
  filters,
  onOpenChange,
}: {
  /** AAAA-MM-DD no horário de Brasília; null = fechado. */
  day: string | null;
  label: string;
  filters: OfferFilters;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const query = toQueryString({
    ...filters,
    page: undefined,
    pageSize: undefined,
    dateFrom: undefined,
    day: day ?? "",
  } as Record<string, string | number | undefined>);

  const count = useQuery({
    queryKey: ["offers", "by-day-count", query],
    queryFn: () => apiFetch<{ count: number }>(`/api/offers/by-day${query}`),
    enabled: !!day,
    gcTime: 0,
  });

  const remove = useMutation({
    mutationFn: () => apiFetch<{ deleted: number }>(`/api/offers/by-day${query}`, { method: "DELETE" }),
    onSuccess: (r) => {
      toast.success(`${r.deleted} oferta(s) de ${label} excluída(s)`);
      qc.invalidateQueries({ queryKey: ["offers"] });
      qc.invalidateQueries({ queryKey: ["stats"] });
      onOpenChange(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const n = count.data?.count ?? 0;

  return (
    <Dialog open={!!day} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Excluir ofertas de {label}?</DialogTitle>
          <DialogDescription>
            {count.isLoading
              ? "Contando ofertas…"
              : n
                ? `${n} oferta(s) desse dia, com os filtros atuais, serão apagadas. Publicadas não entram. Não dá para desfazer.`
                : "Nenhuma oferta para excluir nesse dia com os filtros atuais (publicadas não entram)."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button variant="destructive" onClick={() => remove.mutate()} disabled={!n || remove.isPending}>
            {remove.isPending ? <Loader2 className="animate-spin" /> : <Trash2 />}
            Excluir {n || ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
