import "server-only";
import { createHash } from "crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { decrypt } from "@/lib/crypto";

/**
 * Cliente da Shopee Affiliate Open API (GraphQL).
 *
 * Autenticação (conforme documentação oficial do programa de afiliados):
 *   Authorization: SHA256 Credential={appId}, Timestamp={ts}, Signature={sig}
 *   sig = hex(SHA256(appId + ts + payload + secretKey))
 * O payload é exatamente o corpo JSON enviado. O segredo entra no hash como
 * chave compartilhada (papel equivalente ao HMAC), por isso o corpo assinado
 * precisa ser byte a byte o mesmo enviado na requisição.
 */

const DEFAULT_API_URL = "https://open-api.affiliate.shopee.com.br/graphql";
const PAGE_LIMIT = 50; // máximo por página aceito pela API

export type ShopeeCredentials = { appId: string; secretKey: string };

export type ShopeeProduct = {
  itemId: string;
  shopId: string | null;
  productName: string;
  price: number;
  originalPrice: number | null;
  discountPercent: number;
  /** Em % (ex.: 7 = 7%); null quando a API não informa a comissão. */
  commissionRate: number | null;
  imageUrl: string;
  productLink: string;
  offerLink: string;
  sales: number;
  /** Fim do período da oferta, quando é um prazo real (a API usa o ano 2999 para "sem fim"). */
  offerEndsAt: Date | null;
};

export class ShopeeApiError extends Error {}

/** Credenciais salvas (criptografadas) no banco têm prioridade sobre as variáveis de ambiente. */
export async function getShopeeCredentials(): Promise<ShopeeCredentials> {
  const row = await prisma.integrationCredential.findUnique({ where: { id: "shopee" } });
  if (row) {
    return { appId: decrypt(row.appIdEnc), secretKey: decrypt(row.secretKeyEnc) };
  }
  const appId = process.env.SHOPEE_APP_ID;
  const secretKey = process.env.SHOPEE_SECRET_KEY;
  if (!appId || !secretKey) {
    throw new ShopeeApiError("Credenciais da Shopee não configuradas (banco ou SHOPEE_APP_ID/SHOPEE_SECRET_KEY)");
  }
  return { appId, secretKey };
}

export function buildAuthHeader(creds: ShopeeCredentials, payload: string, timestamp = Math.floor(Date.now() / 1000)) {
  const signature = createHash("sha256")
    .update(`${creds.appId}${timestamp}${payload}${creds.secretKey}`)
    .digest("hex");
  return `SHA256 Credential=${creds.appId}, Timestamp=${timestamp}, Signature=${signature}`;
}

export class ShopeeTransientError extends ShopeeApiError {}
/** Limite de requisições atingido (HTTP 429 ou mensagem de limite da API). */
export class ShopeeRateLimitError extends ShopeeTransientError {
  constructor(message: string, readonly retryAfterMs: number | null) {
    super(message);
  }
}

/** O tempo da execução acabou antes de conseguir resposta (a regra volta para a fila). */
export class ShopeeTimeBudgetError extends ShopeeApiError {
  constructor() {
    super("Sem tempo para consultar a Shopee nesta execução");
  }
}

/** Códigos/HTTP em que vale tentar de novo: "System Error" intermitente, falhas do servidor. */
const RETRYABLE_CODES = new Set([10000, 10030, 10031]);
/** Padrão de tentativas (o garimpo usa o valor configurado em GarimpoSettings.maxAttempts). */
export const DEFAULT_MAX_ATTEMPTS = 3;
const MIN_INTERVAL_MS = 350; // espaçamento mínimo entre pedidos à Shopee (por instância)
const MAX_RATE_LIMIT_WAIT_MS = 30_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let nextSlot = 0;
/** Fila simples compartilhada por todos os workers: intervalo mínimo entre o início de dois pedidos. */
async function throttle() {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + MIN_INTERVAL_MS;
  if (wait) await sleep(wait);
}
/** Após limite de taxa, segura TODOS os pedidos desta instância (não só o que falhou). */
function pauseAll(ms: number) {
  nextSlot = Math.max(nextSlot, Date.now() + ms);
}

/** Contador de requisições reais à API (tentativas incluídas), para o monitoramento. */
export type RequestMeter = { requests: number; rateLimited: number };

export type GraphqlOptions = {
  creds?: ShopeeCredentials;
  meter?: RequestMeter;
  maxAttempts?: number;
  /** Horário-limite (ms): não começa tentativa nem espera que passe dele (limite de 60 s da Vercel). */
  deadline?: number;
};

async function graphql<T>(query: string, variables: Record<string, unknown>, opts: GraphqlOptions = {}): Promise<T> {
  const credentials = opts.creds ?? (await getShopeeCredentials());
  const maxAttempts = Math.max(1, opts.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
  const { deadline } = opts;
  for (let attempt = 1; ; attempt++) {
    if (deadline && deadline - Date.now() < 3_000) throw new ShopeeTimeBudgetError();
    try {
      if (opts.meter) opts.meter.requests++;
      return await graphqlOnce<T>(query, variables, credentials, deadline);
    } catch (err) {
      if (err instanceof ShopeeRateLimitError && opts.meter) opts.meter.rateLimited++;
      if (!(err instanceof ShopeeTransientError) || attempt >= maxAttempts) throw err;
      const wait =
        err instanceof ShopeeRateLimitError
          ? // Respeita o Retry-After quando a API manda; senão espera progressiva (5 s, 10 s, 20 s...).
            Math.min(err.retryAfterMs ?? 5_000 * 2 ** (attempt - 1), MAX_RATE_LIMIT_WAIT_MS)
          : // 0,7 s, 1,4 s, 2,8 s, 4 s + variação aleatória
            Math.min(700 * 2 ** (attempt - 1), 4000) + Math.random() * 400;
      if (deadline && Date.now() + wait > deadline - 3_000) throw err;
      if (err instanceof ShopeeRateLimitError) pauseAll(wait);
      await sleep(wait);
    }
  }
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const secs = Number(value);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : null;
}

const RATE_LIMIT_MESSAGE = /rate.?limit|too many requests|frequen/i;

async function graphqlOnce<T>(
  query: string,
  variables: Record<string, unknown>,
  credentials: ShopeeCredentials,
  deadline?: number,
): Promise<T> {
  await throttle();
  // Assina na hora do envio: o timestamp precisa ser recente a cada tentativa.
  const payload = JSON.stringify({ query, variables });

  const res = await fetch(process.env.SHOPEE_API_URL || DEFAULT_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: buildAuthHeader(credentials, payload),
    },
    body: payload,
    cache: "no-store",
    signal: AbortSignal.timeout(deadline ? Math.max(1_000, Math.min(20_000, deadline - Date.now())) : 20_000),
  });

  const retryAfterMs = parseRetryAfter(res.headers.get("retry-after"));
  const text = await res.text();
  let json: { data?: T; errors?: { message: string; extensions?: { code?: number; message?: string } }[] };
  try {
    json = JSON.parse(text);
  } catch {
    if (res.status === 429) throw new ShopeeRateLimitError("Shopee: limite de requisições (HTTP 429)", retryAfterMs);
    if (res.status >= 500) throw new ShopeeTransientError(`Shopee indisponível (HTTP ${res.status})`);
    throw new ShopeeApiError(`Resposta inválida da Shopee (HTTP ${res.status})`);
  }
  if (!res.ok || json.errors?.length) {
    const err = json.errors?.[0];
    const msg = err?.extensions?.message || err?.message || `HTTP ${res.status}`;
    const code = err?.extensions?.code;
    if (res.status === 429 || RATE_LIMIT_MESSAGE.test(msg)) {
      throw new ShopeeRateLimitError(`Shopee API: limite de requisições (${msg})`, retryAfterMs);
    }
    if (res.status >= 500 || (code !== undefined && RETRYABLE_CODES.has(code))) {
      throw new ShopeeTransientError(`Shopee API: ${msg} (tente de novo em instantes)`);
    }
    throw new ShopeeApiError(`Shopee API: ${msg}`);
  }
  if (!json.data) throw new ShopeeApiError("Shopee API retornou resposta vazia");
  return json.data;
}

const NODE_FIELDS = /* GraphQL */ `
        itemId
        shopId
        productName
        price
        priceMin
        priceMax
        priceDiscountRate
        commissionRate
        imageUrl
        productLink
        offerLink
        sales
        periodEndTime
`;

const PRODUCT_OFFER_QUERY = /* GraphQL */ `
  query ProductOffers($keyword: String, $sortType: Int, $page: Int, $limit: Int) {
    productOfferV2(keyword: $keyword, sortType: $sortType, page: $page, limit: $limit) {
      nodes {
        ${NODE_FIELDS}
      }
      pageInfo {
        page
        limit
        hasNextPage
      }
    }
  }
`;

type RawNode = {
  itemId: number | string;
  shopId?: number | string | null;
  productName: string;
  price?: string | null;
  priceMin?: string | null;
  priceMax?: string | null;
  priceDiscountRate?: number | null;
  commissionRate?: string | null;
  imageUrl: string;
  productLink: string;
  offerLink: string;
  sales?: number | null;
  periodEndTime?: number | null;
};

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

function normalize(node: RawNode): ShopeeProduct {
  const endMs = node.periodEndTime ? Number(node.periodEndTime) * 1000 : NaN;
  const offerEndsAt = Number.isFinite(endMs) && endMs < Date.now() + ONE_YEAR_MS ? new Date(endMs) : null;
  const price = Number(node.priceMin ?? node.price ?? 0);
  const discountPercent = Math.max(0, Math.round(Number(node.priceDiscountRate ?? 0)));
  const originalPrice =
    discountPercent > 0 && discountPercent < 100 ? Math.round((price / (1 - discountPercent / 100)) * 100) / 100 : null;
  // commissionRate vem como fração em string ("0.07") → converte para %. Ausente = desconhecida (null).
  const rawCommission = node.commissionRate == null || node.commissionRate === "" ? NaN : Number(node.commissionRate);
  const commissionRate = Number.isFinite(rawCommission) ? Math.round(rawCommission * 10000) / 100 : null;

  return {
    itemId: String(node.itemId),
    shopId: node.shopId != null ? String(node.shopId) : null,
    productName: node.productName,
    price,
    originalPrice,
    discountPercent,
    commissionRate,
    imageUrl: node.imageUrl,
    productLink: node.productLink,
    offerLink: node.offerLink,
    sales: Number(node.sales ?? 0),
    offerEndsAt,
  };
}

/** Códigos de item da Shopee são numéricos; ofertas manuais sem código ("manual-…") não são verificáveis. */
export function isShopeeItemId(id: string) {
  return /^\d{1,20}$/.test(id);
}

/**
 * Consulta um produto pelo código. Retorna null se ele não está mais no programa
 * de afiliados (oferta encerrada).
 */
export async function lookupProduct(itemId: string, opts: GraphqlOptions = {}): Promise<ShopeeProduct | null> {
  if (!isShopeeItemId(itemId)) return null;
  // itemId validado como só dígitos: seguro para entrar literal na consulta (o tipo do argumento é Int64).
  const query = `{ productOfferV2(itemId: ${itemId}, limit: 1) { nodes { ${NODE_FIELDS} } } }`;
  const data = await graphql<{ productOfferV2: { nodes: RawNode[] } }>(query, {}, opts);
  const node = data.productOfferV2.nodes.find((n) => String(n.itemId) === itemId);
  return node ? normalize(node) : null;
}

export type SearchPageResult = { products: ShopeeProduct[]; hasNextPage: boolean; cacheHit: boolean };
export type SearchPageOptions = GraphqlOptions & {
  sortType?: number;
  page?: number;
  /** Reaproveita respostas desta idade (minutos); 0 desliga o cache. */
  cacheMinutes?: number;
};

/** Palavra-chave normalizada: "Perfume " e "perfume" usam a mesma entrada de cache. */
export function normalizeKeyword(keyword: string) {
  return keyword.trim().toLocaleLowerCase("pt-BR").replace(/\s+/g, " ");
}

/**
 * Uma página de productOfferV2 (50 itens, o máximo da API), sem filtros: a avaliação
 * acontece depois, em etapa separada. Respostas recentes vêm do cache (tabela SearchCache);
 * o cache guarda o JSON cru, então preços e prazos são recalculados a cada uso.
 */
export async function searchPage(keyword: string, opts: SearchPageOptions = {}): Promise<SearchPageResult> {
  const { sortType = 2, page = 1, cacheMinutes = 0 } = opts;
  const key = `v1|${sortType}|${page}|${PAGE_LIMIT}|${normalizeKeyword(keyword)}`;
  type Payload = { nodes: RawNode[]; hasNextPage: boolean };

  if (cacheMinutes > 0) {
    const cached = await prisma.searchCache.findFirst({
      where: { key, fetchedAt: { gte: new Date(Date.now() - cacheMinutes * 60_000) } },
    });
    if (cached) {
      const payload = cached.payload as unknown as Payload;
      return { products: payload.nodes.map(normalize), hasNextPage: payload.hasNextPage, cacheHit: true };
    }
  }

  const data = await graphql<{ productOfferV2: { nodes: RawNode[]; pageInfo: { hasNextPage: boolean } } }>(
    PRODUCT_OFFER_QUERY,
    { keyword, sortType, page, limit: PAGE_LIMIT },
    opts,
  );
  const payload: Payload = { nodes: data.productOfferV2.nodes, hasNextPage: data.productOfferV2.pageInfo.hasNextPage };
  if (cacheMinutes > 0) {
    const json = payload as unknown as Prisma.InputJsonValue;
    await prisma.searchCache.upsert({
      where: { key },
      create: { key, payload: json },
      update: { payload: json, fetchedAt: new Date() },
    });
  }
  return { products: payload.nodes.map(normalize), hasNextPage: payload.hasNextPage, cacheHit: false };
}

/** Apaga entradas de cache antigas (chamado pelo garimpo; barato). */
export async function pruneSearchCache(olderThanMinutes: number) {
  const { count } = await prisma.searchCache.deleteMany({
    where: { fetchedAt: { lt: new Date(Date.now() - olderThanMinutes * 60_000) } },
  });
  return count;
}

const SHORT_LINK_MUTATION = /* GraphQL */ `
  mutation ShortLink($originUrl: String!, $subIds: [String!]) {
    generateShortLink(input: { originUrl: $originUrl, subIds: $subIds }) {
      shortLink
    }
  }
`;

/**
 * Gera link curto de afiliado para um item.
 * Usa `originUrl` quando informado; senão monta a URL do produto a partir de shopId/itemId.
 */
export async function generateShortLink(
  itemId: string,
  opts: { shopId?: string | null; originUrl?: string; subIds?: string[]; meter?: RequestMeter; maxAttempts?: number } = {},
): Promise<string> {
  const originUrl =
    opts.originUrl ??
    (opts.shopId ? `https://shopee.com.br/product/${opts.shopId}/${itemId}` : `https://shopee.com.br/-i.0.${itemId}`);

  const data = await graphql<{ generateShortLink: { shortLink: string } }>(
    SHORT_LINK_MUTATION,
    { originUrl, subIds: (opts.subIds ?? ["curadoria"]).slice(0, 5) },
    { meter: opts.meter, maxAttempts: opts.maxAttempts },
  );
  return data.generateShortLink.shortLink;
}
