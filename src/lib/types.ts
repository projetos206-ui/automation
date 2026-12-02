import type { OfferStatusValue } from "@/lib/validations";

export type CategoryDTO = {
  id: string;
  name: string;
  color: string;
  createdAt: string;
  _count?: { offers: number; rules: number };
};

export type RuleDTO = {
  id: string;
  categoryId: string;
  keyword: string;
  minDiscount: number;
  minCommission: number;
  maxResults: number;
  isActive: boolean;
  lastRunAt: string | null;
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
  affiliateLink: string;
  aiText: string | null;
  status: OfferStatusValue;
  publishedAt: string | null;
  publishedWhere: string | null;
  expiresAt: string | null;
  lastCheckedAt: string | null;
  createdAt: string;
  category: { id: string; name: string; color: string };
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
  found: number;
  created: number;
  skipped: number;
  errors: { ruleId: string; keyword: string; message: string }[];
};
