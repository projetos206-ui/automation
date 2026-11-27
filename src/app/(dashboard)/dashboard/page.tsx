"use client";

import Link from "next/link";
import { CheckCircle2, Clock, Loader2, XCircle } from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CategoryBadge } from "@/components/offers/category-badge";
import { useStats } from "@/hooks/use-api";

const statCards = [
  { key: "PENDING", label: "Pendentes", icon: Clock, className: "text-amber-600 bg-amber-50", href: "/dashboard/ofertas" },
  {
    key: "PUBLISHED",
    label: "Publicados",
    icon: CheckCircle2,
    className: "text-green-600 bg-green-50",
    href: "/dashboard/publicados",
  },
  { key: "REJECTED", label: "Rejeitados", icon: XCircle, className: "text-slate-500 bg-slate-100", href: null },
] as const;

export default function DashboardPage() {
  const { data, isLoading, isError, error } = useStats();

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (isError || !data) return <p className="py-20 text-center text-destructive">{error?.message}</p>;

  const max = Math.max(1, ...data.last7Days.map((d) => d.count));
  const totalWeek = data.last7Days.reduce((s, d) => s + d.count, 0);

  return (
    <div className="space-y-6">
      <PageHeader title="Visão geral" description="Resumo da curadoria de ofertas">
        <Button asChild>
          <Link href="/dashboard/ofertas">Ver ofertas pendentes</Link>
        </Button>
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-3">
        {statCards.map(({ key, label, icon: Icon, className, href }) => {
          const content = (
            <Card className={href ? "transition-shadow hover:shadow-md" : undefined}>
              <CardContent className="flex items-center gap-4 p-5">
                <span className={`flex h-12 w-12 items-center justify-center rounded-full ${className}`}>
                  <Icon className="h-6 w-6" />
                </span>
                <div>
                  <p className="text-sm text-muted-foreground">{label}</p>
                  <p className="text-3xl font-bold tabular-nums">{data.counts[key]}</p>
                </div>
              </CardContent>
            </Card>
          );
          return href ? (
            <Link key={key} href={href}>
              {content}
            </Link>
          ) : (
            <div key={key}>{content}</div>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Publicações nos últimos 7 dias</CardTitle>
            <CardDescription>{totalWeek} publicação(ões) no período</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex h-56 items-end gap-2 sm:gap-4" role="img" aria-label="Gráfico de publicações por dia">
              {data.last7Days.map((d) => (
                <div key={d.date} className="flex h-full flex-1 flex-col items-center justify-end gap-2">
                  <span className="text-xs font-medium tabular-nums">{d.count}</span>
                  <div
                    className="w-full max-w-12 rounded-t-md bg-primary transition-all"
                    style={{ height: `${(d.count / max) * 100}%`, minHeight: d.count ? 4 : 2, opacity: d.count ? 1 : 0.2 }}
                    title={`${d.label}: ${d.count}`}
                  />
                  <span className="text-xs capitalize text-muted-foreground">{d.label.replace(".", "")}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Por categoria</CardTitle>
            <CardDescription>Pendentes / publicadas</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.byCategory.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Nenhuma categoria. <Link href="/dashboard/categorias" className="text-primary underline">Criar</Link>
              </p>
            )}
            {data.byCategory.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2">
                <CategoryBadge name={c.name} color={c.color} />
                <span className="text-sm tabular-nums text-muted-foreground">
                  <span className="font-semibold text-amber-600">{c.pending}</span> /{" "}
                  <span className="font-semibold text-green-600">{c.published}</span>
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
