import { z } from "zod";

export const offerStatusSchema = z.enum(["PENDING", "PUBLISHED", "REJECTED"]);
export type OfferStatusValue = z.infer<typeof offerStatusSchema>;

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Cor deve estar no formato #rrggbb");

export const categoryCreateSchema = z.object({
  name: z.string().trim().min(1, "Nome obrigatório").max(60),
  color: hexColor,
});
export const categoryUpdateSchema = categoryCreateSchema.partial();

export const ruleCreateSchema = z.object({
  categoryId: z.string().min(1, "Categoria obrigatória"),
  keyword: z.string().trim().min(1, "Palavra-chave obrigatória").max(120),
  minDiscount: z.coerce.number().int().min(0).max(100).default(0),
  minCommission: z.coerce.number().min(0).max(100).default(0),
  maxResults: z.coerce.number().int().min(1).max(100).default(20),
  isActive: z.boolean().default(true),
});
export const ruleUpdateSchema = ruleCreateSchema.partial();

/** Ativar/desativar várias regras de uma vez (todas, ou só as de uma categoria). */
export const ruleBulkSchema = z.object({
  isActive: z.boolean(),
  categoryId: z.string().min(1).optional(),
});

const emptyToUndefined = (v: unknown) => (v === "" || v === null || v === "all" ? undefined : v);

export const offersQuerySchema = z.object({
  categoryId: z.preprocess(emptyToUndefined, z.string().optional()),
  status: z.preprocess(emptyToUndefined, offerStatusSchema.optional()),
  minDiscount: z.preprocess(emptyToUndefined, z.coerce.number().int().min(0).max(100).optional()),
  dateFrom: z.preprocess(emptyToUndefined, z.coerce.date().optional()),
  dateTo: z.preprocess(emptyToUndefined, z.coerce.date().optional()),
  search: z.preprocess(emptyToUndefined, z.string().trim().max(120).optional()),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
});

export const offerStatusUpdateSchema = z
  .object({
    status: offerStatusSchema,
    publishedWhere: z.string().trim().max(120).optional(),
  })
  .refine((d) => d.status !== "PUBLISHED" || !!d.publishedWhere, {
    message: "Informe onde a oferta foi publicada",
    path: ["publishedWhere"],
  });

/** Hosts de imagem da Shopee (mesma lista usada pelo proxy de download). */
export const SHOPEE_IMAGE_HOST = /(^|\.)(susercontent\.com|shopee\.com\.br|shopee\.com)$/i;

const httpsUrl = z
  .string()
  .trim()
  .url("URL inválida")
  .refine((u) => u.startsWith("https://"), "A URL deve começar com https://");

export const offerCreateSchema = z
  .object({
    categoryId: z.string().min(1, "Escolha uma categoria"),
    /** Link de afiliado (s.shopee.com.br) ou link normal do produto; vazio = gera a partir de productUrl. */
    affiliateLink: z.preprocess((v) => (v === "" ? undefined : v), httpsUrl.optional()),
    title: z.string().trim().min(3, "Título obrigatório").max(300),
    price: z.coerce.number().positive("Preço deve ser maior que zero").max(1_000_000),
    originalPrice: z.preprocess(
      (v) => (v === "" || v === null || v === undefined ? undefined : v),
      z.coerce.number().positive().max(1_000_000).optional(),
    ),
    imageUrl: httpsUrl.refine((u) => {
      try {
        return SHOPEE_IMAGE_HOST.test(new URL(u).hostname);
      } catch {
        return false;
      }
    }, "Use o endereço de uma imagem da Shopee (botão direito na foto do produto > Copiar endereço da imagem)"),
    /** URL da página do produto (vinda do favorito); usada para descobrir o itemId. */
    productUrl: httpsUrl.optional(),
    /** Quando a oferta acaba; vazio = sem prazo (ainda verificada pela API, se possível). */
    expiresAt: z.preprocess(
      (v) => (v === "" || v === null ? undefined : v),
      z.coerce
        .date()
        .refine((d) => d.getTime() > Date.now(), "O fim da oferta precisa estar no futuro")
        .optional(),
    ),
    generateText: z.boolean().default(true),
    aiText: z.string().trim().max(1000).optional(),
  })
  .refine((d) => d.originalPrice === undefined || d.originalPrice > d.price, {
    message: "O preço original deve ser maior que o preço atual",
    path: ["originalPrice"],
  })
  .refine((d) => !!d.affiliateLink || !!d.productUrl, {
    message: "Cole o link do produto ou o link de afiliado",
    path: ["affiliateLink"],
  })
  .refine((d) => d.generateText || !!d.aiText, {
    message: "Escreva o texto ou marque para gerar com IA",
    path: ["aiText"],
  });
export type OfferCreateInput = z.input<typeof offerCreateSchema>;

export const offerTextUpdateSchema = z.object({
  aiText: z.string().trim().min(1).max(1000),
});

export const shopeeCredentialsSchema = z.object({
  appId: z.string().trim().min(1, "App ID obrigatório").max(100),
  secretKey: z.string().trim().min(1, "Secret Key obrigatória").max(200),
});

export const runRulesSchema = z.object({
  ruleId: z.string().optional(),
});
