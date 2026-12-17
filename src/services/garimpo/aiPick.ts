import "server-only";
import { formatBRL } from "@/lib/utils";
import { getGeminiJsonModel } from "@/services/geminiService";
import type { ShopeeProduct } from "@/services/shopeeClient";

/**
 * CURADORIA PELO GEMINI
 *
 * Na busca pelo prompt, a mesma resposta também traz a categoria de cada produto escolhido
 * (sem categoria específica, o garimpo põe em "Geral").
 *
 * Depois dos filtros (desconto, comissão, duplicados), o Gemini recebe os produtos novos
 * aprovados de uma pesquisa e escolhe, seguindo o critério escrito pelo usuário, quais
 * entram como oferta (no máximo o limite da pesquisa). Os demais contam como
 * "não escolhidos pelo Gemini" no monitoramento. Se o Gemini falhar, a pesquisa segue
 * sem curadoria (entram os de maior desconto, como antes).
 */

/** Produtos mandados ao Gemini por pesquisa: mantém o prompt pequeno e a resposta rápida. */
export const AI_PICK_MAX_CANDIDATES = 40;

export type AiPickInput = {
  criteria: string;
  keyword: string;
  categoryName: string;
  max: number;
  candidates: ShopeeProduct[];
  /** Busca pelo prompt: o Gemini também diz em qual destas categorias cada produto entra. */
  categories?: string[];
};

export type AiPick = { product: ShopeeProduct; categoryName: string | null };

export function buildPickPrompt({ criteria, keyword, categoryName, max, candidates, categories }: AiPickInput) {
  const lines = candidates.map((p, i) =>
    [
      `${i}. ${p.productName.slice(0, 140)}`,
      `preço ${formatBRL(p.price)}`,
      p.originalPrice ? `de ${formatBRL(p.originalPrice)}` : null,
      `${p.discountPercent}% OFF`,
      p.commissionRate != null ? `comissão ${p.commissionRate}%` : null,
      `${p.sales} vendidos`,
    ]
      .filter(Boolean)
      .join(" | "),
  );

  const classify = !!categories;
  return `Você faz a curadoria de ofertas da Shopee para um grupo de promoções.
Pesquisa: "${keyword}"${classify ? "" : ` (categoria: ${categoryName})`}.

Critério do curador:
${criteria.trim()}

Produtos encontrados (número. nome | preço | preço original | desconto | comissão | vendas):
${lines.join("\n")}

Escolha os produtos que melhor atendem ao critério, do melhor para o pior, no máximo ${max}.
Pode escolher menos (ou nenhum) se os outros não atenderem ao critério.
${
  classify
    ? `Para cada produto escolhido, diga a categoria, usando exatamente um destes nomes: ${
        categories.length ? categories.map((c) => `"${c}"`).join(", ") : "(nenhuma)"
      }. Se nenhuma servir bem, use null.
Responda só com JSON no formato {"escolhidos": [{"n": número, "categoria": "nome" ou null}]}.`
    : `Responda só com JSON no formato {"escolhidos": [números]}.`
}`;
}

/** Lê a resposta do Gemini: índices válidos, sem repetir, no máximo `max`, com a categoria (se veio). */
export function parsePickResponse(
  raw: string,
  total: number,
  max: number,
): { index: number; categoryName: string | null }[] {
  const json = raw.replace(/```[a-z]*|```/gi, "").trim();
  const data: unknown = JSON.parse(json);
  const list = Array.isArray(data) ? data : (data as { escolhidos?: unknown })?.escolhidos;
  if (!Array.isArray(list)) throw new Error("Resposta do Gemini sem a lista \"escolhidos\"");
  const picked: { index: number; categoryName: string | null }[] = [];
  for (const v of list) {
    const obj = v && typeof v === "object" ? (v as { n?: unknown; categoria?: unknown }) : null;
    const rawIndex = obj ? obj.n : v;
    const i = typeof rawIndex === "string" ? Number(rawIndex) : rawIndex;
    const categoryName = typeof obj?.categoria === "string" && obj.categoria.trim() ? obj.categoria.trim() : null;
    if (typeof i === "number" && Number.isInteger(i) && i >= 0 && i < total && !picked.some((p) => p.index === i)) {
      picked.push({ index: i, categoryName });
    }
    if (picked.length >= max) break;
  }
  return picked;
}

/** Pede ao Gemini os melhores produtos; devolve-os na ordem escolhida. Lança em caso de falha. */
export async function pickBestProducts(input: AiPickInput, timeoutMs: number): Promise<AiPick[]> {
  if (!input.candidates.length) return [];
  const result = await getGeminiJsonModel(timeoutMs).generateContent(buildPickPrompt(input));
  if (result.response.candidates?.[0]?.finishReason === "MAX_TOKENS") {
    throw new Error("Gemini cortou a resposta da curadoria");
  }
  const picked = parsePickResponse(result.response.text(), input.candidates.length, input.max);
  return picked.map((p) => ({ product: input.candidates[p.index], categoryName: p.categoryName }));
}
