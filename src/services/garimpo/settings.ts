import "server-only";
import type { Category, GarimpoSettings, SearchRule } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { Filters } from "@/services/garimpo/evaluate";

/** Lê a configuração global (cria com os padrões na primeira vez). */
export async function getGarimpoSettings(): Promise<GarimpoSettings> {
  return prisma.garimpoSettings.upsert({ where: { id: "default" }, create: { id: "default" }, update: {} });
}

/** Filtro efetivo: o da palavra-chave, senão o da categoria, senão o padrão do garimpo. */
export function resolveFilters(
  rule: Pick<SearchRule, "minDiscount" | "minCommission" | "maxResults">,
  category: Pick<Category, "minDiscount" | "minCommission" | "maxResults">,
  settings: GarimpoSettings,
): Filters {
  return {
    minDiscount: rule.minDiscount ?? category.minDiscount ?? settings.minDiscount,
    minCommission: rule.minCommission ?? category.minCommission ?? settings.minCommission,
    maxResults: rule.maxResults ?? category.maxResults ?? settings.maxResults,
    unknownCommission: settings.unknownCommission,
  };
}
