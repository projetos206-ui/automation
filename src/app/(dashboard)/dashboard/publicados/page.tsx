"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ExternalLink, Loader2, RotateCcw } from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { CategoryBadge } from "@/components/offers/category-badge";
import { Pagination } from "@/components/pagination";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCategories, useOffers, useUpdateOfferStatus } from "@/hooks/use-api";
import { formatBRL, formatDateTime } from "@/lib/utils";

export default function PublicadosPage() {
  const [categoryId, setCategoryId] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);

  const categories = useCategories();
  const offers = useOffers({
    status: "PUBLISHED",
    categoryId,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    page,
    pageSize: 25,
  });
  const reopen = useUpdateOfferStatus();

  return (
    <div>
      <PageHeader title="Publicados" description="Histórico de ofertas publicadas" />

      <div className="mb-6 grid gap-3 rounded-lg border bg-background p-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label>Categoria</Label>
          <Select
            value={categoryId}
            onValueChange={(v) => {
              setCategoryId(v);
              setPage(1);
            }}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas</SelectItem>
              {categories.data?.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="from">Publicado de</Label>
          <Input
            id="from"
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="to">Até</Label>
          <Input
            id="to"
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </div>

      <Card>
        {offers.isLoading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : offers.isError ? (
          <p className="py-16 text-center text-destructive">{offers.error.message}</p>
        ) : !offers.data?.items.length ? (
          <p className="py-16 text-center text-muted-foreground">Nenhuma oferta publicada no período.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16" />
                <TableHead>Produto</TableHead>
                <TableHead>Categoria</TableHead>
                <TableHead>Preço</TableHead>
                <TableHead>Onde</TableHead>
                <TableHead>Publicado em</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {offers.data.items.map((o) => (
                <TableRow key={o.id}>
                  <TableCell>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={o.imageUrl} alt="" className="h-12 w-12 rounded object-cover" loading="lazy" />
                  </TableCell>
                  <TableCell className="max-w-xs">
                    <p className="line-clamp-2 font-medium">{o.title}</p>
                    <a
                      href={o.affiliateLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
                    >
                      <ExternalLink className="h-3 w-3" /> link
                    </a>
                  </TableCell>
                  <TableCell>
                    <CategoryBadge name={o.category.name} color={o.category.color} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatBRL(o.price)}
                    {o.discountPercent > 0 && (
                      <span className="ml-1 text-xs font-semibold text-primary">-{o.discountPercent}%</span>
                    )}
                  </TableCell>
                  <TableCell>{o.publishedWhere}</TableCell>
                  <TableCell className="whitespace-nowrap">{formatDateTime(o.publishedAt)}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={reopen.isPending && reopen.variables?.id === o.id}
                      onClick={() =>
                        reopen.mutate(
                          { id: o.id, status: "PENDING" },
                          { onSuccess: () => toast.success("Oferta reaberta (voltou para pendentes)") },
                        )
                      }
                    >
                      <RotateCcw />
                      Reabrir
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {offers.data && offers.data.items.length > 0 && (
        <Pagination
          page={offers.data.page}
          totalPages={offers.data.totalPages}
          total={offers.data.total}
          onChange={setPage}
        />
      )}
    </div>
  );
}
