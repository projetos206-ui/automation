import "server-only";
import { createHash } from "crypto";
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
  commissionRate: number; // em % (ex.: 7 = 7%)
  imageUrl: string;
  productLink: string;
  offerLink: string;
  sales: number;
  /** Fim do período da oferta, quando é um prazo real (a API usa o ano 2999 para "sem fim"). */
  offerEndsAt: Date | null;
};

export type SearchOptions = {
  maxResults?: number;
  minDiscount?: number;
  minCommission?: number; // em %
  /** 1 RELEVANCE_DESC, 2 ITEM_SOLD_DESC, 3 PRICE_DESC, 4 PRICE_ASC, 5 COMMISSION_DESC */
  sortType?: 1 | 2 | 3 | 4 | 5;
  maxPages?: number;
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

/** Códigos/HTTP em que vale tentar de novo: "System Error" intermitente, limite de taxa, falhas do servidor. */
const RETRYABLE_CODES = new Set([10000, 10030, 10031]);
// A API de afiliados devolve "System Error" (10000) de forma intermitente em ~metade das
// chamadas, independentemente da consulta; por isso várias tentativas com espera crescente.
const MAX_ATTEMPTS = 5;
const MIN_INTERVAL_MS = 350; // espaçamento mínimo entre pedidos à Shopee (por instância)

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let nextSlot = 0;
/** Fila simples: garante um intervalo mínimo entre o início de dois pedidos. */
async function throttle() {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + MIN_INTERVAL_MS;
  if (wait) await sleep(wait);
}

async function graphql<T>(query: string, variables: Record<string, unknown>, creds?: ShopeeCredentials): Promise<T> {
  const credentials = creds ?? (await getShopeeCredentials());
  for (let attempt = 1; ; attempt++) {
    try {
      return await graphqlOnce<T>(query, variables, credentials);
    } catch (err) {
      if (!(err instanceof ShopeeTransientError) || attempt >= MAX_ATTEMPTS) throw err;
      // 0,7s, 1,4s, 2,8s, 4s + variação aleatória
      await sleep(Math.min(700 * 2 ** (attempt - 1), 4000) + Math.random() * 400);
    }
  }
}

async function graphqlOnce<T>(query: string, variables: Record<string, unknown>, credentials: ShopeeCredentials): Promise<T> {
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
    signal: AbortSignal.timeout(20_000),
  });

  const text = await res.text();
  let json: { data?: T; errors?: { message: string; extensions?: { code?: number; message?: string } }[] };
  try {
    json = JSON.parse(text);
  } catch {
    if (res.status === 429 || res.status >= 500) throw new ShopeeTransientError(`Shopee indisponível (HTTP ${res.status})`);
    throw new ShopeeApiError(`Resposta inválida da Shopee (HTTP ${res.status})`);
  }
  if (!res.ok || json.errors?.length) {
    const err = json.errors?.[0];
    const msg = err?.extensions?.message || err?.message || `HTTP ${res.status}`;
    const code = err?.extensions?.code;
    if (res.status === 429 || res.status >= 500 || (code !== undefined && RETRYABLE_CODES.has(code))) {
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
  // commissionRate vem como fração em string ("0.07") → converte para %.
  const commissionRate = Math.round(Number(node.commissionRate ?? 0) * 10000) / 100;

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
export async function lookupProduct(itemId: string): Promise<ShopeeProduct | null> {
  if (!isShopeeItemId(itemId)) return null;
  // itemId validado como só dígitos: seguro para entrar literal na consulta (o tipo do argumento é Int64).
  const query = `{ productOfferV2(itemId: ${itemId}, limit: 1) { nodes { ${NODE_FIELDS} } } }`;
  const data = await graphql<{ productOfferV2: { nodes: RawNode[] } }>(query, {});
  const node = data.productOfferV2.nodes.find((n) => String(n.itemId) === itemId);
  return node ? normalize(node) : null;
}

/** Consulta productOfferV2, pagina e filtra por desconto/comissão mínimos. */
export async function searchOffers(keyword: string, options: SearchOptions = {}): Promise<ShopeeProduct[]> {
  const { maxResults = 20, minDiscount = 0, minCommission = 0, sortType = 2, maxPages = 5 } = options;
  const creds = await getShopeeCredentials();
  const results: ShopeeProduct[] = [];

  for (let page = 1; page <= maxPages && results.length < maxResults; page++) {
    const data = await graphql<{
      productOfferV2: { nodes: RawNode[]; pageInfo: { hasNextPage: boolean } };
    }>(PRODUCT_OFFER_QUERY, { keyword, sortType, page, limit: PAGE_LIMIT }, creds);

    const { nodes, pageInfo } = data.productOfferV2;
    for (const p of nodes.map(normalize)) {
      if (p.discountPercent >= minDiscount && p.commissionRate >= minCommission && p.price > 0) {
        results.push(p);
        if (results.length >= maxResults) break;
      }
    }
    if (!pageInfo.hasNextPage) break;
  }

  return results;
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
  opts: { shopId?: string | null; originUrl?: string; subIds?: string[] } = {},
): Promise<string> {
  const originUrl =
    opts.originUrl ??
    (opts.shopId ? `https://shopee.com.br/product/${opts.shopId}/${itemId}` : `https://shopee.com.br/-i.0.${itemId}`);

  const data = await graphql<{ generateShortLink: { shortLink: string } }>(SHORT_LINK_MUTATION, {
    originUrl,
    subIds: (opts.subIds ?? ["curadoria"]).slice(0, 5),
  });
  return data.generateShortLink.shortLink;
}
