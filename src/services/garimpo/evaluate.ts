/**
 * Etapa de aprovação do garimpo, separada da busca: recebe tudo o que a API devolveu
 * e decide o que vira oferta, registrando o motivo de cada descarte.
 * Função pura (sem banco/API) para poder ser testada isoladamente.
 */
import type { ShopeeProduct } from "@/services/shopeeClient";

export type Filters = {
  minDiscount: number;
  minCommission: number;
  maxResults: number;
  /** O que fazer quando a API não informa a comissão. */
  unknownCommission: "APPROVE" | "REJECT";
};

export type DiscardReason =
  | "discount" // desconto abaixo do mínimo
  | "commission" // comissão abaixo do mínimo (ou desconhecida, se a política for REJECT)
  | "stock" // sem estoque (a API de afiliados não informa estoque hoje; fica sempre 0)
  | "incomplete" // faltam dados essenciais (id, nome, imagem)
  | "invalidPrice" // preço zerado, inválido ou desconto incoerente
  | "noLink"; // sem link de afiliado nem link do produto para gerar um

export type Evaluation = {
  approved: ShopeeProduct[];
  /** Aprovados cuja comissão a API não informou (entraram pela política APPROVE). */
  commissionUnknown: number;
  discarded: Record<DiscardReason, number>;
};

export const MAX_PRICE = 1_000_000;

export function emptyDiscards(): Record<DiscardReason, number> {
  return { discount: 0, commission: 0, stock: 0, incomplete: 0, invalidPrice: 0, noLink: 0 };
}

const isHttpUrl = (u: string | null | undefined) => !!u && /^https?:\/\/\S+$/i.test(u);

/** Valida os preços antes de qualquer cálculo de desconto. */
export function validatePrice(p: Pick<ShopeeProduct, "price" | "originalPrice" | "discountPercent">): boolean {
  if (!Number.isFinite(p.price) || p.price <= 0 || p.price > MAX_PRICE) return false;
  if (!Number.isInteger(p.discountPercent) || p.discountPercent < 0 || p.discountPercent >= 100) return false;
  if (p.originalPrice != null) {
    if (!Number.isFinite(p.originalPrice) || p.originalPrice <= p.price || p.originalPrice > MAX_PRICE * 100) return false;
  } else if (p.discountPercent > 0) {
    return false; // desconto sem preço original calculável = dado incoerente
  }
  return true;
}

export function evaluateProduct(p: ShopeeProduct, f: Filters): DiscardReason | null {
  if (!p.itemId || !p.productName?.trim() || !isHttpUrl(p.imageUrl)) return "incomplete";
  if (!validatePrice(p)) return "invalidPrice";
  if (!isHttpUrl(p.offerLink) && !isHttpUrl(p.productLink)) return "noLink";
  if (p.discountPercent < f.minDiscount) return "discount";
  if (p.commissionRate == null) return f.unknownCommission === "REJECT" ? "commission" : null;
  if (p.commissionRate < f.minCommission) return "commission";
  return null;
}

/**
 * Avalia todos os produtos (sem repetir o mesmo item) e ordena os aprovados por maior
 * desconto (desempate: mais vendidos). O limite por pesquisa é aplicado depois, já
 * descontando os que existem no banco, para que novos produtos ocupem as vagas.
 */
export function evaluateProducts(products: ShopeeProduct[], f: Filters): Evaluation {
  const discarded = emptyDiscards();
  const approved: ShopeeProduct[] = [];
  const seen = new Set<string>();
  let commissionUnknown = 0;

  for (const p of products) {
    if (seen.has(p.itemId)) continue;
    seen.add(p.itemId);
    const reason = evaluateProduct(p, f);
    if (reason) discarded[reason]++;
    else {
      approved.push(p);
      if (p.commissionRate == null) commissionUnknown++;
    }
  }

  approved.sort((a, b) => b.discountPercent - a.discountPercent || b.sales - a.sales);
  return { approved, commissionUnknown, discarded };
}
