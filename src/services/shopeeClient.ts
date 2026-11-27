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

async function graphql<T>(query: string, variables: Record<string, unknown>, creds?: ShopeeCredentials): Promise<T> {
  const credentials = creds ?? (await getShopeeCredentials());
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
    throw new ShopeeApiError(`Resposta inválida da Shopee (HTTP ${res.status})`);
  }
  if (!res.ok || json.errors?.length) {
    const err = json.errors?.[0];
    const msg = err?.extensions?.message || err?.message || `HTTP ${res.status}`;
    throw new ShopeeApiError(`Shopee API: ${msg}`);
  }
  if (!json.data) throw new ShopeeApiError("Shopee API retornou resposta vazia");
  return json.data;
}

const PRODUCT_OFFER_QUERY = /* GraphQL */ `
  query ProductOffers($keyword: String, $sortType: Int, $page: Int, $limit: Int) {
    productOfferV2(keyword: $keyword, sortType: $sortType, page: $page, limit: $limit) {
      nodes {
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
};

function normalize(node: RawNode): ShopeeProduct {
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
  };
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
  mutation ShortLink($originUrl: String!, $subIds: [String]) {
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
