import "server-only";
import { formatBRL } from "@/lib/utils";
import { getGeminiJsonModel } from "@/services/geminiService";
import type { ShopeeProduct } from "@/services/shopeeClient";

/**
 * CURADORIA PELO GEMINI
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
};

export function buildPickPrompt({ criteria, keyword, categoryName, max, candidates }: AiPickInput) {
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

  return `Você faz a curadoria de ofertas da Shopee para um grupo de promoções.
Pesquisa: "${keyword}" (categoria: ${categoryName}).

Critério do curador:
${criteria.trim()}

Produtos encontrados (número. nome | preço | preço original | desconto | comissão | vendas):
${lines.join("\n")}

Escolha os produtos que melhor atendem ao critério, do melhor para o pior, no máximo ${max}.
Pode escolher menos (ou nenhum) se os outros não atenderem ao critério.
Responda só com JSON no formato {"escolhidos": [números]}.`;
}

/** Lê a resposta do Gemini: índices válidos, sem repetir, no máximo `max`. */
export function parsePickResponse(raw: string, total: number, max: number): number[] {
  const json = raw.replace(/```[a-z]*|```/gi, "").trim();
  const data: unknown = JSON.parse(json);
  const list = Array.isArray(data) ? data : (data as { escolhidos?: unknown })?.escolhidos;
  if (!Array.isArray(list)) throw new Error("Resposta do Gemini sem a lista \"escolhidos\"");
  const picked: number[] = [];
  for (const v of list) {
    const i = typeof v === "string" ? Number(v) : v;
    if (typeof i === "number" && Number.isInteger(i) && i >= 0 && i < total && !picked.includes(i)) picked.push(i);
    if (picked.length >= max) break;
  }
  return picked;
}

/** Pede ao Gemini os melhores produtos; devolve-os na ordem escolhida. Lança em caso de falha. */
export async function pickBestProducts(input: AiPickInput, timeoutMs: number): Promise<ShopeeProduct[]> {
  if (!input.candidates.length) return [];
  const result = await getGeminiJsonModel(timeoutMs).generateContent(buildPickPrompt(input));
  if (result.response.candidates?.[0]?.finishReason === "MAX_TOKENS") {
    throw new Error("Gemini cortou a resposta da curadoria");
  }
  const picked = parsePickResponse(result.response.text(), input.candidates.length, input.max);
  return picked.map((i) => input.candidates[i]);
}
