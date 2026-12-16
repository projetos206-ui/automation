"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, PackageSearch, Plus, RefreshCw, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { AddOfferDialog } from "@/components/offers/add-offer-dialog";
import { DeleteDayDialog } from "@/components/offers/delete-day-dialog";
import { OfferCard } from "@/components/offers/offer-card";
import { Pagination } from "@/components/pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCategories, useOffers, type OfferFilters } from "@/hooks/use-api";
import { useDebounce } from "@/hooks/use-debounce";
import { readBookmarkletPrefill, type BookmarkletPrefill } from "@/lib/bookmarklet";
import { apiFetch } from "@/lib/fetcher";
import type { FetchRunSummary, OfferDTO } from "@/lib/types";
import type { OfferStatusValue } from "@/lib/validations";

const TIME_ZONE = "America/Sao_Paulo";
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }); // AAAA-MM-DD
const dayLong = new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, weekday: "long", day: "2-digit", month: "2-digit" });
const dayShort = new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, day: "2-digit", month: "2-digit" });

/** Separa as ofertas da página por dia (de chegada ou, nas publicadas, de publicação). */
function groupByDay(items: OfferDTO[], byPublished: boolean) {
  const today = dayKey.format(new Date());
  const yesterday = dayKey.format(new Date(Date.now() - 86_400_000));
  const groups = new Map<string, { day: string; label: string; shortLabel: string; items: OfferDTO[] }>();
  for (const o of items) {
    const date = new Date((byPublished && o.publishedAt) || o.createdAt);
    const day = dayKey.format(date);
    let g = groups.get(day);
    if (!g) {
      const shortLabel = dayShort.format(date);
      const label = day === today ? `Hoje, ${shortLabel}` : day === yesterday ? `Ontem, ${shortLabel}` : dayLong.format(date);
      g = { day, label, shortLabel, items: [] };
      groups.set(day, g);
    }
    g.items.push(o);
  }
  return Array.from(groups.values());
}

export default function OfertasPage() {
  const [categoryId, setCategoryId] = useState("all");
  const [status, setStatus] = useState<OfferStatusValue | "all">("PENDING");
  const [minDiscount, setMinDiscount] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [addOpen, setAddOpen] = useState(false);
  const [prefill, setPrefill] = useState<BookmarkletPrefill | null>(null);
  const [deleteDay, setDeleteDay] = useState<{ day: string; label: string } | null>(null);

  // Chegada pelo favorito "Enviar para curadoria" (?add=1&title=...): abre o formulário preenchido.
  useEffect(() => {
    const data = readBookmarkletPrefill(window.location.search);
    if (!data) return;
    setPrefill(data);
    setAddOpen(true);
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  function openAdd(o: boolean) {
    setAddOpen(o);
    if (!o) setPrefill(null);
  }

  const debouncedSearch = useDebounce(search.trim());
  const debouncedDiscount = useDebounce(minDiscount);

  const filters: OfferFilters = {
    categoryId,
    status,
    minDiscount: debouncedDiscount || undefined,
    dateFrom: dateFrom || undefined,
    search: debouncedSearch || undefined,
    page,
    pageSize: 24,
  };

  const categories = useCategories();
  const offers = useOffers(filters);
  const qc = useQueryClient();

  const fallbackCount = useQuery({
    queryKey: ["offers", "fallback-count"],
    queryFn: () => apiFetch<{ count: number }>("/api/offers/regenerate-fallback"),
  });

  // Reescreve com o Gemini os textos padrão, em rodadas (cada uma cabe no limite da Vercel).
  const redoTexts = useMutation({
    mutationFn: async () => {
      let updated = 0;
      let error: string | null = null;
      const toastId = toast.loading("Reescrevendo textos com o Gemini…");
      try {
        for (let round = 0; round < 15; round++) {
          const r = await apiFetch<{ updated: number; remaining: number; error: string | null }>(
            "/api/offers/regenerate-fallback",
            { method: "POST" },
          );
          updated += r.updated;
          error = r.error;
          qc.invalidateQueries({ queryKey: ["offers"] });
          if (!r.remaining || !r.updated) break;
          toast.loading(`${updated} texto(s) reescrito(s) · faltam ${r.remaining}…`, { id: toastId });
        }
      } finally {
        toast.dismiss(toastId);
      }
      return { updated, error };
    },
    onSuccess: ({ updated, error }) => {
      if (error) toast.warning(`${updated} texto(s) reescrito(s). Gemini parou: ${error}`, { duration: 10_000 });
      else toast.success(`${updated} texto(s) reescrito(s) com o Gemini`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Apaga ofertas vencidas e confere na API se o desconto das pendentes ainda vale.
  const verify = useMutation({
    mutationFn: () =>
      apiFetch<{
        deletedByDeadline: number;
        checked: number;
        deletedByCheck: number;
        checkError: string | null;
        remaining: number;
      }>("/api/offers/verify", { method: "POST" }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["offers"] });
      qc.invalidateQueries({ queryKey: ["stats"] });
      const removed = r.deletedByDeadline + r.deletedByCheck;
      const msg =
        `${r.checked} verificada(s) · ${removed} encerrada(s) e excluída(s)` +
        (r.remaining ? ` · faltam ${r.remaining}, clique de novo` : "");
      if (r.checkError) toast.warning(`${msg}. A Shopee falhou: ${r.checkError}`, { duration: 10_000 });
      else toast.success(msg);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Cada chamada trabalha ~45 s (limite da Vercel); repete em rodadas até cobrir todas as regras.
  const runNow = useMutation({
    mutationFn: async () => {
      const MAX_ROUNDS = 20;
      const total = { created: 0, found: 0, processed: 0, aiPickErrors: 0, errors: [] as FetchRunSummary["errors"] };
      const toastId = toast.loading("Buscando ofertas na Shopee…");
      try {
        for (let round = 1; round <= MAX_ROUNDS; round++) {
          const s = await apiFetch<FetchRunSummary>("/api/rules/run", { method: "POST", json: {} });
          total.created += s.created;
          total.found += s.found;
          total.processed += s.rulesProcessed;
          total.aiPickErrors += s.aiPickErrors;
          total.errors.push(...s.errors);
          qc.invalidateQueries({ queryKey: ["offers"] });
          qc.invalidateQueries({ queryKey: ["stats"] });
          if (!s.rulesRemaining) break;
          // Sem progresso nesta rodada: para em vez de repetir para sempre.
          if (!s.rulesProcessed && !s.created) break;
          toast.loading(
            `Rodada ${round}: ${total.created} oferta(s) nova(s) · faltam ${s.rulesRemaining} regra(s)…`,
            { id: toastId },
          );
        }
      } finally {
        toast.dismiss(toastId);
      }
      return total;
    },
    onSuccess: (t) => {
      const msg =
        `${t.created} nova(s) oferta(s) · ${t.processed} regra(s) concluída(s)` +
        (t.aiPickErrors ? ` · Gemini não conseguiu escolher em ${t.aiPickErrors} pesquisa(s) (entraram as de maior desconto)` : "");
      if (t.errors.length) {
        const uniq = Array.from(new Set(t.errors.map((e) => e.message)));
        toast.warning(`${msg}. ${t.errors.length} regra(s) com erro: ${uniq.slice(0, 2).join("; ")}`, {
          duration: 10_000,
        });
      } else if (t.aiPickErrors) toast.warning(msg, { duration: 10_000 });
      else toast.success(msg);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const resetPage = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setPage(1);
  };

  return (
    <div>
      <PageHeader title="Ofertas" description="Copie o texto, baixe a imagem, publique e marque como publicado.">
        {!!fallbackCount.data?.count && (
          <Button variant="outline" onClick={() => redoTexts.mutate()} disabled={redoTexts.isPending}>
            {redoTexts.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />}
            Refazer {fallbackCount.data.count} texto(s) padrão
          </Button>
        )}
        <Button
          variant="outline"
          onClick={() => verify.mutate()}
          disabled={verify.isPending}
          title="Exclui ofertas que acabaram e confere se o desconto das pendentes continua"
        >
          {verify.isPending ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
          Verificar ofertas
        </Button>
        <Button variant="outline" onClick={() => runNow.mutate()} disabled={runNow.isPending}>
          {runNow.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          Buscar agora
        </Button>
        <Button onClick={() => setAddOpen(true)}>
          <Plus />
          Adicionar oferta
        </Button>
      </PageHeader>
      <AddOfferDialog open={addOpen} onOpenChange={openAdd} prefill={prefill} />
      <DeleteDayDialog
        day={deleteDay?.day ?? null}
        label={deleteDay?.label ?? ""}
        filters={filters}
        onOpenChange={(o) => !o && setDeleteDay(null)}
      />

      <Tabs value={categoryId} onValueChange={resetPage(setCategoryId)} className="mb-4">
        <TabsList>
          <TabsTrigger value="all">Todas</TabsTrigger>
          {categories.data?.map((c) => (
            <TabsTrigger key={c.id} value={c.id}>
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c.color }} />
              {c.name}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="mb-6 grid gap-3 rounded-lg border bg-background p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5">
          <Label>Status</Label>
          <Select value={status} onValueChange={(v) => resetPage(setStatus)(v as OfferStatusValue | "all")}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="PENDING">Pendentes</SelectItem>
              <SelectItem value="PUBLISHED">Publicadas</SelectItem>
              <SelectItem value="REJECTED">Descartadas</SelectItem>
              <SelectItem value="all">Todos</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="minDiscount">Desconto mínimo (%)</Label>
          <Input
            id="minDiscount"
            type="number"
            min={0}
            max={100}
            placeholder="0"
            value={minDiscount}
            onChange={(e) => resetPage(setMinDiscount)(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dateFrom">A partir de</Label>
          <Input id="dateFrom" type="date" value={dateFrom} onChange={(e) => resetPage(setDateFrom)(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="search">Buscar título</Label>
          <Input
            id="search"
            placeholder="Ex.: fone bluetooth"
            value={search}
            onChange={(e) => resetPage(setSearch)(e.target.value)}
          />
        </div>
      </div>

      {offers.isLoading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : offers.isError ? (
        <p className="py-20 text-center text-destructive">{offers.error.message}</p>
      ) : !offers.data?.items.length ? (
        <div className="flex flex-col items-center gap-2 py-20 text-center text-muted-foreground">
          <PackageSearch className="h-10 w-10" />
          <p>Nenhuma oferta encontrada com esses filtros.</p>
          <p className="text-sm">A busca automática roda às 9h, às 21h e à meia-noite das datas duplas (1/1, 2/2…). Ou clique em &quot;Buscar agora&quot;.</p>
        </div>
      ) : (
        <>
          <div className={`space-y-8 ${offers.isFetching ? "opacity-70" : ""}`}>
            {groupByDay(offers.data.items, status === "PUBLISHED").map((g) => (
              <section key={g.day}>
                <div className="mb-3 flex items-center justify-between gap-2 border-b pb-2">
                  <h2 className="font-semibold capitalize">
                    {g.label}{" "}
                    <span className="text-sm font-normal normal-case text-muted-foreground">
                      · {g.items.length} {g.items.length === 1 ? "oferta" : "ofertas"}
                      {offers.data.totalPages > 1 ? " nesta página" : ""}
                    </span>
                  </h2>
                  {status !== "PUBLISHED" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setDeleteDay({ day: g.day, label: g.shortLabel })}
                    >
                      <Trash2 />
                      Excluir dia
                    </Button>
                  )}
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                  {g.items.map((o) => (
                    <OfferCard key={o.id} offer={o} />
                  ))}
                </div>
              </section>
            ))}
          </div>
          <Pagination
            page={offers.data.page}
            totalPages={offers.data.totalPages}
            total={offers.data.total}
            onChange={setPage}
          />
        </>
      )}
    </div>
  );
}
