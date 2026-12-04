"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiFetch, toQueryString } from "@/lib/fetcher";
import type { CategoryDTO, GarimpoSettingsDTO, OfferDTO, Paginated, RuleDTO, StatsDTO } from "@/lib/types";
import type { OfferStatusValue } from "@/lib/validations";

export const queryKeys = {
  categories: ["categories"] as const,
  rules: ["rules"] as const,
  offers: (filters: Record<string, unknown>) => ["offers", filters] as const,
  stats: ["stats"] as const,
  garimpo: ["garimpo-settings"] as const,
};

export function useGarimpoSettings() {
  return useQuery({
    queryKey: queryKeys.garimpo,
    queryFn: () => apiFetch<GarimpoSettingsDTO>("/api/settings/garimpo"),
  });
}

export function useCategories() {
  return useQuery({ queryKey: queryKeys.categories, queryFn: () => apiFetch<CategoryDTO[]>("/api/categories") });
}

export function useRules() {
  return useQuery({ queryKey: queryKeys.rules, queryFn: () => apiFetch<RuleDTO[]>("/api/rules") });
}

export function useStats() {
  return useQuery({ queryKey: queryKeys.stats, queryFn: () => apiFetch<StatsDTO>("/api/stats") });
}

export type OfferFilters = {
  categoryId?: string;
  status?: OfferStatusValue | "all";
  minDiscount?: number | string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  page?: number;
  pageSize?: number;
};

export function useOffers(filters: OfferFilters) {
  return useQuery({
    queryKey: queryKeys.offers(filters),
    queryFn: () =>
      apiFetch<Paginated<OfferDTO>>(`/api/offers${toQueryString(filters as Record<string, string | number | undefined>)}`),
    placeholderData: (prev) => prev,
  });
}

function useInvalidateOffers() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["offers"] });
    qc.invalidateQueries({ queryKey: queryKeys.stats });
  };
}

export function useUpdateOfferStatus() {
  const invalidate = useInvalidateOffers();
  return useMutation({
    mutationFn: (vars: { id: string; status: OfferStatusValue; publishedWhere?: string }) =>
      apiFetch<OfferDTO>(`/api/offers/${vars.id}/status`, {
        method: "PATCH",
        json: { status: vars.status, publishedWhere: vars.publishedWhere },
      }),
    onSuccess: invalidate,
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useRegenerateText() {
  const invalidate = useInvalidateOffers();
  return useMutation({
    mutationFn: (id: string) => apiFetch<OfferDTO>(`/api/offers/${id}/regenerate`, { method: "POST" }),
    onSuccess: () => {
      toast.success("Texto regenerado");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useUpdateOfferText() {
  const invalidate = useInvalidateOffers();
  return useMutation({
    mutationFn: (vars: { id: string; aiText: string }) =>
      apiFetch<OfferDTO>(`/api/offers/${vars.id}`, { method: "PATCH", json: { aiText: vars.aiText } }),
    onSuccess: () => {
      toast.success("Texto salvo");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });
}
