import type { OfferStatusValue } from "@/lib/validations";

export type CategoryDTO = {
  id: string;
  name: string;
  color: string;
  minDiscount: number | null;
  minCommission: number | null;
  maxResults: number | null;
  createdAt: string;
  _count?: { offers: number; rules: number };
};

export type RuleDTO = {
  id: string;
  categoryId: string;
  keyword: string;
  /** null = usa o da categoria / padrão do garimpo */
  minDiscount: number | null;
  minCommission: number | null;
  maxResults: number | null;
  isActive: boolean;
  /** Gerada pelo Gemini a partir do prompt da busca. */
  fromPrompt: boolean;
  lastRunAt: string | null;
  lockedUntil: string | null;
  lastStatus: "SUCCESS" | "PARTIAL" | "ERROR" | null;
  lastError: string | null;
  lastDurationMs: number | null;
  lastFound: number | null;
  lastImported: number | null;
  createdAt: string;
  category: { id: string; name: string; color: string };
};

export type OfferDTO = {
  id: string;
  categoryId: string;
  shopeeItemId: string;
  title: string;
  price: number;
  originalPrice: number | null;
  discountPercent: number;
  imageUrl: string;
  /** mp4 do produto para Shorts/Reels; null = produto sem vídeo capturado. */
  videoUrl: string | null;
  affiliateLink: string;
  aiText: string | null;
  status: OfferStatusValue;
  publishedAt: string | null;
  publishedWhere: string | null;
  expiresAt: string | null;
  lastCheckedAt: string | null;
  commissionRate: number | null;
  rediscountedAt: string | null;
  createdAt: string;
  category: { id: string; name: string; color: string };
};

export type GarimpoSettingsDTO = {
  minDiscount: number;
  minCommission: number;
  maxResults: number;
  maxPages: number;
  sortType: number;
  concurrency: number;
  cacheMinutes: number;
  maxAttempts: number;
  unknownCommission: "APPROVE" | "REJECT";
  /** Busca pelo prompt ligada: o Gemini gera as buscas e distribui os produtos nas categorias. */
  aiPickEnabled: boolean;
  aiPickPrompt: string;
  /** Palavras-chave que o Gemini gerou a partir do prompt (só leitura). */
  promptKeywords?: string[];
  /** Erro ao gerar as buscas no último salvamento (só leitura). */
  promptError?: string | null;
};

export type Paginated<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type StatsDTO = {
  counts: Record<OfferStatusValue, number>;
  last7Days: { date: string; label: string; count: number }[];
  byCategory: { id: string; name: string; color: string; pending: number; published: number }[];
};

export type FetchRunSummary = {
  rulesProcessed: number;
  /** Regras que ficaram para a próxima rodada por falta de tempo. */
  rulesRemaining: number;
  /** Regras puladas porque já estavam rodando em outro processo. */
  rulesLocked: number;
  /** Produtos devolvidos pela API (antes dos filtros). */
  found: number;
  approved: number;
  created: number;
  /** Ofertas pendentes que tiveram o preço atualizado. */
  updated: number;
  /** Duplicados: produtos aprovados que já existiam. */
  skipped: number;
  discarded: number;
  apiRequests: number;
  cacheHits: number;
  textsUpgraded: number;
  /** Pesquisas em que a curadoria do Gemini falhou (entraram os de maior desconto). */
  aiPickErrors: number;
  durationMs: number;
  errors: { ruleId: string; keyword: string; message: string }[];
};
