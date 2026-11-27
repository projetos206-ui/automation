import "server-only";

const SHOPEE_LINK_HOST = /(^|\.)(shopee\.com\.br|shopee\.com|shope\.ee)$/i;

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
