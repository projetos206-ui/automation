import "server-only";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { formatBRL } from "@/lib/utils";

export const MAX_TEXT_LENGTH = 500;
/** Início do texto padrão usado quando o Gemini falha (permite achar e refazer depois). */
export const FALLBACK_MARKER = "🔥 *OFERTA RELÂMPAGO!*";
const LINK_TOKEN = "{{LINK}}";

export type OfferTextInput = {
  title: string;
  price: number;
  originalPrice?: number | null;
  discountPercent: number;
  affiliateLink: string;
  categoryName?: string;
};

let client: GoogleGenerativeAI | null = null;
function getClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY não configurada");
  client ??= new GoogleGenerativeAI(apiKey);
  return client;
}

/** Modelo que responde só JSON, para decisões (ex.: curadoria das ofertas). */
export function getGeminiJsonModel(timeoutMs: number) {
  return getClient().getGenerativeModel(
    {
      model: process.env.GEMINI_MODEL || "gemini-flash-lite-latest",
      generationConfig: { temperature: 0.2, maxOutputTokens: 4096, responseMimeType: "application/json" },
    },
    { timeout: timeoutMs },
  );
}

function getModel() {
  return getClient().getGenerativeModel(
    {
      // Apelido "-latest" acompanha o modelo mais novo (modelos fixos são aposentados pelo Google).
      // A versão "lite" não gasta tempo raciocinando e responde em ~1s, ideal para textos curtos.
      model: process.env.GEMINI_MODEL || "gemini-flash-lite-latest",
      // Modelos novos "pensam" antes de responder e esse raciocínio conta no limite de tokens;
      // um limite baixo corta o texto no meio. O tamanho final é garantido por finalize().
      generationConfig: { temperature: 0.9, maxOutputTokens: 4096 },
    },
    { timeout: 45_000 },
  );
}

function buildPrompt(offer: OfferTextInput) {
  const linhas = [
    `Produto: ${offer.title}`,
    offer.categoryName ? `Categoria: ${offer.categoryName}` : null,
    `Preço atual: ${formatBRL(offer.price)}`,
    offer.originalPrice ? `Preço original: ${formatBRL(offer.originalPrice)}` : null,
    offer.discountPercent > 0 ? `Desconto: ${offer.discountPercent}%` : null,
  ].filter(Boolean);

  return `Você é especialista em marketing. Crie uma mensagem curta e urgente para divulgar este produto:
${linhas.join("\n")}

Regras obrigatórias:
- Português do Brasil, formatada para WhatsApp.
- Use emojis com moderação e destaque com *negrito* (um asterisco de cada lado, nunca dois).
- Inclua o preço${offer.discountPercent > 0 ? " e o desconto" : ""}.
- Escreva exatamente o marcador ${LINK_TOKEN} na última linha, onde vai o link. Não escreva nenhuma URL.
- No máximo ${MAX_TEXT_LENGTH - 80} caracteres no total.
- Responda apenas com a mensagem, sem comentários, aspas ou blocos de código.`;
}

/** Garante link presente, formatação de WhatsApp e limite de caracteres. */
function finalize(raw: string, link: string) {
  let body = raw
    .replace(/```[a-z]*|```/gi, "")
    .replace(/\*\*(.+?)\*\*/g, "*$1*")
    .replace(/https?:\/\/\S+/g, "")
    .split(LINK_TOKEN)
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const suffix = `\n\n👉 ${link}`;
  const maxBody = MAX_TEXT_LENGTH - suffix.length;
  if (body.length > maxBody) {
    const cut = body.slice(0, maxBody - 1);
    const lastBreak = Math.max(cut.lastIndexOf("\n"), cut.lastIndexOf(". "), cut.lastIndexOf("! "));
    body = (lastBreak > maxBody * 0.6 ? cut.slice(0, lastBreak + 1) : cut).trim() + "…";
  }
  return `${body}${suffix}`;
}

/** Texto padrão usado quando o Gemini falha, para a oferta não ficar sem texto. */
export function fallbackOfferText(offer: OfferTextInput) {
  const parts = [
    FALLBACK_MARKER,
    ``,
    `🛍️ ${offer.title}`,
    ``,
    offer.originalPrice ? `~De ${formatBRL(offer.originalPrice)}~` : null,
    `💰 *Por ${formatBRL(offer.price)}*${offer.discountPercent > 0 ? ` (${offer.discountPercent}% OFF)` : ""}`,
    ``,
    `⏳ Corre que acaba rápido!`,
  ].filter((p) => p !== null);
  return finalize(parts.join("\n"), offer.affiliateLink);
}

/** Gera texto curto (máx. 500 caracteres) para WhatsApp com o link de afiliado embutido. */
export async function generateOfferText(offer: OfferTextInput): Promise<string> {
  const result = await getModel().generateContent(buildPrompt(offer));
  const finishReason = result.response.candidates?.[0]?.finishReason;
  if (finishReason === "MAX_TOKENS") throw new Error("Gemini cortou a resposta (limite de tokens)");
  const text = result.response.text();
  if (!text?.trim()) throw new Error("Gemini retornou texto vazio");
  return finalize(text, offer.affiliateLink);
}

/** Como generateOfferText, mas nunca lança: cai no texto padrão em caso de erro. */
export async function generateOfferTextSafe(offer: OfferTextInput): Promise<{ text: string; usedFallback: boolean }> {
  try {
    return { text: await generateOfferText(offer), usedFallback: false };
  } catch (err) {
    console.error("[gemini] falha ao gerar texto:", err instanceof Error ? err.message : err);
    return { text: fallbackOfferText(offer), usedFallback: true };
  }
}
