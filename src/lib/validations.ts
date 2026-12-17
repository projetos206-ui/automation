import { z } from "zod";

export const offerStatusSchema = z.enum(["PENDING", "PUBLISHED", "REJECTED"]);
export type OfferStatusValue = z.infer<typeof offerStatusSchema>;

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Cor deve estar no formato #rrggbb");

/** Número opcional: vazio/null = herda o padrão (categoria → configuração do garimpo). */
const inherited = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (v === "" || v === undefined || v === null ? null : v), schema.nullable());

const filterFields = {
  minDiscount: inherited(z.coerce.number().int().min(0).max(99)),
  /** Comissão mínima em % */
  minCommission: inherited(z.coerce.number().min(0).max(100)),
  maxResults: inherited(z.coerce.number().int().min(1).max(50)),
};

export const categoryCreateSchema = z.object({
  name: z.string().trim().min(1, "Nome obrigatório").max(60),
  color: hexColor,
  ...filterFields,
});
export const categoryUpdateSchema = categoryCreateSchema.partial();

export const ruleCreateSchema = z.object({
  categoryId: z.string().min(1, "Categoria obrigatória"),
  keyword: z.string().trim().min(1, "Palavra-chave obrigatória").max(120),
  ...filterFields,
  isActive: z.boolean().default(true),
});
export const ruleUpdateSchema = ruleCreateSchema.partial();

/** Ativar/desativar várias regras de uma vez: as regras visíveis (ids) ou as de uma categoria. */
export const ruleBulkSchema = z.object({
  isActive: z.boolean(),
  categoryId: z.string().min(1).optional(),
  ids: z.array(z.string().min(1)).max(2000).optional(),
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
/** Hosts de vídeo da Shopee (mesmos CDNs; usada também pelo proxy de download do vídeo). */
export const SHOPEE_VIDEO_HOST = SHOPEE_IMAGE_HOST;

/** Vídeo da Shopee em https; vazio = sem vídeo. */
export const shopeeVideoUrl = z.preprocess(
  (v) => (v === "" || v === null ? undefined : v),
  z
    .string()
    .trim()
    .url("URL do vídeo inválida")
    .refine((u) => {
      try {
        const url = new URL(u);
        return url.protocol === "https:" && SHOPEE_VIDEO_HOST.test(url.hostname);
      } catch {
        return false;
      }
    }, "Use o endereço de um vídeo da Shopee")
    .optional(),
);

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
    /** Vídeo do produto (vindo do favorito), só quando a página tinha um. */
    videoUrl: shopeeVideoUrl,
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

export const garimpoSettingsSchema = z.object({
  minDiscount: z.coerce.number().int().min(0).max(99),
  minCommission: z.coerce.number().min(0).max(100),
  maxResults: z.coerce.number().int().min(1).max(50),
  maxPages: z.coerce.number().int().min(1).max(5),
  /** Valores aceitos pela API (productOfferV2.sortType). */
  sortType: z.coerce.number().int().min(1).max(5),
  concurrency: z.coerce.number().int().min(1).max(4),
  cacheMinutes: z.coerce.number().int().min(0).max(120),
  maxAttempts: z.coerce.number().int().min(1).max(6),
  unknownCommission: z.enum(["APPROVE", "REJECT"]),
  aiPickEnabled: z.boolean().default(false),
  aiPickPrompt: z.string().trim().max(2000, "Critério do Gemini: no máximo 2000 caracteres").default(""),
})
  .refine((d) => !d.aiPickEnabled || !!d.aiPickPrompt, {
    message: "Escreva o critério para o Gemini escolher as ofertas",
    path: ["aiPickPrompt"],
  });

export const monitoringQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(7),
  categoryId: z.preprocess(emptyToUndefined, z.string().optional()),
  ruleId: z.preprocess(emptyToUndefined, z.string().optional()),
});

export const runRulesSchema = z.object({
  ruleId: z.string().optional(),
});
