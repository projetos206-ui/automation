import "server-only";
import type { GarimpoSettings } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getGeminiJsonModel } from "@/services/geminiService";

/**
 * BUSCA PELO PROMPT
 *
 * Com a busca pelo prompt ligada, o Gemini lê o prompt do usuário e gera as palavras-chave
 * que o garimpo pesquisa na Shopee. Elas viram regras automáticas (fromPrompt = true) na
 * categoria "Geral" — assim a fila, a trava e o monitoramento continuam os mesmos — e são
 * geradas de novo só quando o prompt muda. As regras cadastradas à mão ficam de fora.
 *
 * Depois da busca, a curadoria (aiPick.ts) escolhe os produtos e diz a categoria de cada um;
 * sem categoria específica, o produto fica em "Geral".
 */

export const GENERAL_CATEGORY = "Geral";
export const MAX_PROMPT_KEYWORDS = 12;
const KEYWORDS_TIMEOUT_MS = 20_000;

/** A busca está no modo prompt (ligada e com prompt escrito). */
export function isPromptSearch(settings: Pick<GarimpoSettings, "aiPickEnabled" | "aiPickPrompt">) {
  return settings.aiPickEnabled && !!settings.aiPickPrompt.trim();
}

/** Categoria "Geral" (cria na primeira vez). */
export async function ensureGeneralCategory() {
  return prisma.category.upsert({
    where: { name: GENERAL_CATEGORY },
    create: { name: GENERAL_CATEGORY, color: "#64748b" },
    update: {},
  });
}

export function buildKeywordsPrompt(prompt: string, categoryNames: string[]) {
  return `Você monta as pesquisas de um garimpo de ofertas da Shopee Brasil para um grupo de promoções.

O que o curador quer encontrar:
${prompt.trim()}
${categoryNames.length ? `\nCategorias do grupo (só como referência): ${categoryNames.join(", ")}.\n` : ""}
Gere de 5 a ${MAX_PROMPT_KEYWORDS} termos de busca para a Shopee que encontrem esses produtos.
Cada termo deve ser curto (1 a 4 palavras), em português, do jeito que um comprador digitaria,
sem repetir o mesmo produto com outras palavras e sem marcas, a não ser que o curador peça.
Responda só com JSON no formato {"buscas": ["termo", ...]}.`;
}

/** Lê a resposta do Gemini: termos únicos (sem diferenciar maiúsculas), no máximo MAX_PROMPT_KEYWORDS. */
export function parseKeywordsResponse(raw: string): string[] {
  const data: unknown = JSON.parse(raw.replace(/```[a-z]*|```/gi, "").trim());
  const list = Array.isArray(data) ? data : (data as { buscas?: unknown })?.buscas;
  if (!Array.isArray(list)) throw new Error('Resposta do Gemini sem a lista "buscas"');
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const v of list) {
    if (typeof v !== "string") continue;
    const k = v.replace(/\s+/g, " ").trim().slice(0, 80);
    const key = k.toLocaleLowerCase("pt-BR");
    if (!k || seen.has(key)) continue;
    seen.add(key);
    keywords.push(k);
    if (keywords.length >= MAX_PROMPT_KEYWORDS) break;
  }
  if (!keywords.length) throw new Error("O Gemini não gerou nenhuma busca para o prompt");
  return keywords;
}

export async function generatePromptKeywords(prompt: string, categoryNames: string[]) {
  const result = await getGeminiJsonModel(KEYWORDS_TIMEOUT_MS).generateContent(buildKeywordsPrompt(prompt, categoryNames));
  if (result.response.candidates?.[0]?.finishReason === "MAX_TOKENS") {
    throw new Error("Gemini cortou a resposta das buscas");
  }
  return parseKeywordsResponse(result.response.text());
}

/**
 * Garante que as regras automáticas correspondem ao prompt atual. Só chama o Gemini quando
 * o prompt mudou (ou ainda não há regras do prompt). Lança se o Gemini falhar.
 */
export async function syncPromptRules(settings: GarimpoSettings, opts: { force?: boolean } = {}) {
  const prompt = settings.aiPickPrompt.trim();
  if (!isPromptSearch(settings)) return { changed: false };

  const existing = await prisma.searchRule.findMany({ where: { fromPrompt: true }, select: { id: true, keyword: true } });
  if (!opts.force && settings.promptRulesFor === prompt && existing.length) return { changed: false };

  const [general, categories] = await Promise.all([
    ensureGeneralCategory(),
    prisma.category.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
  ]);
  const keywords = await generatePromptKeywords(
    prompt,
    categories.map((c) => c.name).filter((n) => n !== GENERAL_CATEGORY),
  );

  // Mantém as buscas que continuam (preserva a última execução) e troca o resto.
  const wanted = new Map(keywords.map((k) => [k.toLocaleLowerCase("pt-BR"), k]));
  const stale = existing.filter((r) => !wanted.has(r.keyword.toLocaleLowerCase("pt-BR")));
  for (const r of existing) wanted.delete(r.keyword.toLocaleLowerCase("pt-BR"));

  await prisma.$transaction([
    prisma.searchRule.deleteMany({ where: { id: { in: stale.map((r) => r.id) } } }),
    prisma.searchRule.createMany({
      data: [...wanted.values()].map((keyword) => ({ keyword, categoryId: general.id, fromPrompt: true, isActive: true })),
    }),
    prisma.garimpoSettings.update({ where: { id: settings.id }, data: { promptRulesFor: prompt } }),
  ]);
  return { changed: true, keywords };
}
