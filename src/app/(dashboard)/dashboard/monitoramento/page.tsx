"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, RefreshCw } from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { CategoryBadge } from "@/components/offers/category-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCategories, useRules } from "@/hooks/use-api";
import { apiFetch, toQueryString } from "@/lib/fetcher";
import { formatDateTime } from "@/lib/utils";

type Monitoring = {
  days: number;
  queue: { scheduled: number; running: number; ok: number; error: number; neverRun: number };
  totals: {
    executed: number;
    errors: number;
    cacheHits: number;
    apiRequests: number;
    found: number;
    approved: number;
    imported: number;
    updated: number;
    rediscounted: number;
    duplicates: number;
    avgDurationMs: number;
    totalDurationMs: number;
  };
  discards: Record<string, number>;
  byKeyword: {
    ruleId: string | null;
    keyword: string;
    categoryId: string | null;
    runs: number;
    errors: number;
    found: number;
    approved: number;
    imported: number;
    duplicates: number;
    apiRequests: number;
    avgDurationMs: number;
  }[];
  recentErrors: { keyword: string; startedAt: string; error: string | null }[];
};

const DISCARD_LABELS: [string, string][] = [
  ["discount", "Desconto insuficiente"],
  ["commission", "Comissão insuficiente"],
  ["duplicate", "Produto duplicado (já existia)"],
  ["overLimit", "Acima do limite por pesquisa"],
  ["aiRejected", "Não escolhidas pelo Gemini"],
  ["invalidPrice", "Preço inválido ou incoerente"],
  ["incomplete", "Dados incompletos"],
  ["noLink", "Sem link válido"],
  ["stock", "Sem estoque (API não informa estoque)"],
  ["apiError", "Erro da API (pesquisas)"],
];

const nf = new Intl.NumberFormat("pt-BR");
const secs = (ms: number) => `${(ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s`;
const duration = (ms: number) =>
  ms >= 3_600_000 ? `${(ms / 3_600_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} h` : ms >= 60_000 ? `${Math.round(ms / 60_000)} min` : secs(ms);

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-lg border bg-background p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{typeof value === "number" ? nf.format(value) : value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export default function MonitoramentoPage() {
  const [days, setDays] = useState("7");
  const [categoryId, setCategoryId] = useState("all");
  const [ruleId, setRuleId] = useState("all");
  const categories = useCategories();
  const rules = useRules();

  const params = { days, categoryId: categoryId === "all" ? undefined : categoryId, ruleId: ruleId === "all" ? undefined : ruleId };
  const data = useQuery({
    queryKey: ["monitoring", params],
    queryFn: () => apiFetch<Monitoring>(`/api/monitoring${toQueryString(params)}`),
    refetchInterval: 30_000,
  });
  const m = data.data;
  const catById = new Map((categories.data ?? []).map((c) => [c.id, c]));
  const ruleOptions = (rules.data ?? []).filter((r) => categoryId === "all" || r.categoryId === categoryId);
  const totalDiscards = m ? Object.values(m.discards).reduce((a, b) => a + b, 0) : 0;

  return (
    <div className="space-y-6">
      <PageHeader title="Monitoramento" description="Desempenho do garimpo e motivos de descarte (atualiza a cada 30 s)">
        <Button variant="outline" onClick={() => data.refetch()} disabled={data.isFetching}>
          {data.isFetching ? <Loader2 className="animate-spin" /> : <RefreshCw />} Atualizar
        </Button>
      </PageHeader>

      <div className="flex flex-wrap gap-2">
        <Select value={days} onValueChange={setDays}>
          <SelectTrigger className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="1">Últimas 24 h</SelectItem>
            <SelectItem value="7">Últimos 7 dias</SelectItem>
            <SelectItem value="30">Últimos 30 dias</SelectItem>
            <SelectItem value="90">Últimos 90 dias</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={categoryId}
          onValueChange={(v) => {
            setCategoryId(v);
            setRuleId("all");
          }}
        >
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
        <Select value={ruleId} onValueChange={setRuleId}>
          <SelectTrigger className="w-64">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas as palavras-chave</SelectItem>
            {ruleOptions.map((r) => (
              <SelectItem key={r.id} value={r.id}>
                {r.keyword}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {!m ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          <section>
            <h2 className="mb-2 text-sm font-medium text-muted-foreground">Fila agora (regras ativas)</h2>
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <Stat label="Pesquisas programadas" value={m.queue.scheduled} />
              <Stat label="Em andamento" value={m.queue.running} />
              <Stat label="Última execução ok" value={m.queue.ok} />
              <Stat label="Última execução com erro" value={m.queue.error} />
              <Stat label="Nunca executadas" value={m.queue.neverRun} />
            </div>
          </section>

          <section>
            <h2 className="mb-2 text-sm font-medium text-muted-foreground">No período</h2>
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
              <Stat label="Pesquisas executadas" value={m.totals.executed} hint={`${nf.format(m.totals.cacheHits)} pelo cache`} />
              <Stat label="Produtos encontrados" value={m.totals.found} />
              <Stat label="Produtos aprovados" value={m.totals.approved} />
              <Stat label="Produtos importados" value={m.totals.imported} hint={`${nf.format(m.totals.updated)} com preço atualizado`} />
              <Stat label="Produtos descartados" value={totalDiscards} />
              <Stat label="Produtos duplicados" value={m.totals.duplicates} hint={`${nf.format(m.totals.rediscounted)} voltaram à promoção`} />
              <Stat label="Pesquisas com erro" value={m.totals.errors} />
              <Stat label="Requisições à Shopee" value={m.totals.apiRequests} hint="tentativas incluídas" />
              <Stat label="Tempo médio por pesquisa" value={secs(m.totals.avgDurationMs)} />
              <Stat label="Tempo total de importação" value={duration(m.totals.totalDurationMs)} />
            </div>
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Motivos de descarte</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableBody>
                    {DISCARD_LABELS.map(([key, label]) => (
                      <TableRow key={key}>
                        <TableCell>{label}</TableCell>
                        <TableCell className="text-right tabular-nums">{nf.format(m.discards[key] ?? 0)}</TableCell>
                        <TableCell className="w-16 text-right text-xs tabular-nums text-muted-foreground">
                          {totalDiscards ? `${Math.round(((m.discards[key] ?? 0) / totalDiscards) * 100)}%` : "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Erros recentes</CardTitle>
              </CardHeader>
              <CardContent>
                {!m.recentErrors.length ? (
                  <p className="text-sm text-muted-foreground">Nenhum erro no período.</p>
                ) : (
                  <ul className="space-y-2 text-sm">
                    {m.recentErrors.map((e, i) => (
                      <li key={i} className="border-b pb-2 last:border-0">
                        <span className="font-medium">{e.keyword}</span>{" "}
                        <span className="text-xs text-muted-foreground">{formatDateTime(e.startedAt)}</span>
                        <p className="text-xs text-destructive">{e.error}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Resultado por palavra-chave</CardTitle>
            </CardHeader>
            <CardContent>
              {!m.byKeyword.length ? (
                <p className="text-sm text-muted-foreground">Nenhuma pesquisa no período.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Palavra-chave</TableHead>
                      <TableHead>Categoria</TableHead>
                      <TableHead className="text-right">Execuções</TableHead>
                      <TableHead className="text-right">Encontrados</TableHead>
                      <TableHead className="text-right">Aprovados</TableHead>
                      <TableHead className="text-right">Importados</TableHead>
                      <TableHead className="text-right">Duplicados</TableHead>
                      <TableHead className="text-right">Erros</TableHead>
                      <TableHead className="text-right">Requisições</TableHead>
                      <TableHead className="text-right">Tempo médio</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {m.byKeyword.map((k) => {
                      const c = k.categoryId ? catById.get(k.categoryId) : undefined;
                      return (
                        <TableRow key={`${k.ruleId}-${k.keyword}-${k.categoryId}`}>
                          <TableCell className="font-medium">{k.keyword}</TableCell>
                          <TableCell>{c ? <CategoryBadge name={c.name} color={c.color} /> : "—"}</TableCell>
                          <TableCell className="text-right tabular-nums">{nf.format(k.runs)}</TableCell>
                          <TableCell className="text-right tabular-nums">{nf.format(k.found)}</TableCell>
                          <TableCell className="text-right tabular-nums">{nf.format(k.approved)}</TableCell>
                          <TableCell className="text-right font-medium tabular-nums">{nf.format(k.imported)}</TableCell>
                          <TableCell className="text-right tabular-nums">{nf.format(k.duplicates)}</TableCell>
                          <TableCell className="text-right tabular-nums">{nf.format(k.errors)}</TableCell>
                          <TableCell className="text-right tabular-nums">{nf.format(k.apiRequests)}</TableCell>
                          <TableCell className="text-right tabular-nums">{secs(k.avgDurationMs)}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
