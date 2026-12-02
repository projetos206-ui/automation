import "server-only";
import { generateShortLink } from "@/services/shopeeClient";

const SHOPEE_LINK_HOST = /(^|\.)(shopee\.com\.br|shopee\.com|shope\.ee)$/i;
/** Links curtos de afiliado: só eles carregam a identificação da afiliada. */
const AFFILIATE_HOST = /^(s\.shopee\.com\.br|shope\.ee)$/i;

export function isAffiliateLink(url: string) {
  try {
    return AFFILIATE_HOST.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

export class AffiliateLinkError extends Error {}

/**
 * Garante um link de afiliado. Se vier um link curto de afiliado, usa como está;
 * se vier o link normal do produto, gera o link curto pela Open API.
 */
export async function ensureAffiliateLink(input: { affiliateLink?: string; productUrl?: string }) {
  if (input.affiliateLink && isAffiliateLink(input.affiliateLink)) return input.affiliateLink;

  const origin = input.affiliateLink || input.productUrl;
  const parsed = origin ? parseShopeeProductUrl(origin) : null;
  if (!origin || !parsed) {
    throw new AffiliateLinkError(
      "Informe o link do produto na Shopee (shopee.com.br/...) ou um link de afiliado (s.shopee.com.br/...).",
    );
  }
  try {
    return await generateShortLink(parsed.itemId, { shopId: parsed.shopId, originUrl: origin });
  } catch (err) {
    throw new AffiliateLinkError(
      `Não foi possível gerar o link de afiliado automaticamente (${err instanceof Error ? err.message : "erro"}). ` +
        "Tente de novo ou gere no portal (Link personalizado) e cole aqui.",
    );
  }
}

/** Extrai shopId/itemId de URLs de produto: ".../Nome-i.{shop}.{item}" ou "/product/{shop}/{item}". */
export function parseShopeeProductUrl(url: string): { shopId: string; itemId: string } | null {
  let text = url;
  try {
    text = decodeURIComponent(url);
  } catch {}
  const m = text.match(/-i\.(\d+)\.(\d+)/) ?? text.match(/\/product\/(\d+)\/(\d+)/);
  return m ? { shopId: m[1], itemId: m[2] } : null;
}

/**
 * Descobre o itemId de um link da Shopee. Links curtos de afiliado
 * (s.shopee.com.br/xxxx) são seguidos manualmente, só em hosts da Shopee.
 * Retorna null se não conseguir; quem chama decide o fallback.
 */
export async function resolveShopeeItemId(link: string): Promise<string | null> {
  let current = link;
  for (let hop = 0; hop < 4; hop++) {
    const parsed = parseShopeeProductUrl(current);
    if (parsed) return parsed.itemId;

    let url: URL;
    try {
      url = new URL(current);
    } catch {
      return null;
    }
    if (url.protocol !== "https:" || !SHOPEE_LINK_HOST.test(url.hostname)) return null;

    try {
      const res = await fetch(url, {
        method: "GET",
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
        headers: { "User-Agent": "Mozilla/5.0" },
      });
      const location = res.headers.get("location");
      if (!location) return null;
      current = new URL(location, url).toString();
    } catch {
      return null;
    }
  }
  return null;
}
