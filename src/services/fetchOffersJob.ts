import "server-only";
import { randomUUID } from "crypto";
import type { Category, GarimpoSettings, Prisma, SearchRule } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { FetchRunSummary } from "@/lib/types";
import {
  generateShortLink,
  getShopeeCredentials,
  pruneSearchCache,
  searchPage,
  ShopeeTimeBudgetError,
  type RequestMeter,
  type ShopeeCredentials,
  type ShopeeProduct,
} from "@/services/shopeeClient";
import { FALLBACK_MARKER, fallbackOfferText, generateOfferText } from "@/services/geminiService";
import { emptyDiscards, evaluateProducts, type DiscardReason, type Filters } from "@/services/garimpo/evaluate";
import { getGarimpoSettings, resolveFilters } from "@/services/garimpo/settings";
import { AI_PICK_MAX_CANDIDATES, pickBestProducts } from "@/services/garimpo/aiPick";
import { ensureGeneralCategory, GENERAL_CATEGORY, isPromptSearch, syncPromptRules } from "@/services/garimpo/promptSearch";

/**
 * GARIMPO — fila de palavras-chave
 *
 *  1. carrega as regras ativas (as que rodaram há mais tempo primeiro). Com a busca pelo
 *     prompt ligada, só as regras geradas pelo Gemini a partir do prompt (promptSearch.ts);
 *  2. N workers (GarimpoSettings.concurrency) pegam regras da fila; cada regra é
 *     travada no banco (lockedUntil) para não rodar duas vezes ao mesmo tempo;
 *  3. busca na API (com cache curto e paginação só quando a 1ª página não basta);
 *  4. avalia os produtos (etapa separada: evaluate.ts) e guarda o motivo de cada descarte;
 *  5. verifica duplicados em lote pelo ID do produto da Shopee;
 *  6. importa os novos em lote, atualiza preços dos já existentes e grava o histórico;
 *  7. registra a pesquisa em SearchRun (monitoramento).
 *
 * Na busca pelo prompt, a curadoria do Gemini também escolhe a categoria de cada produto
 * novo; sem categoria específica (ou se o Gemini falhar), ele entra em "Geral".
 *
 * Os textos novos entram com o texto padrão e, no tempo que sobra, são reescritos pelo
 * Gemini (assim a busca não fica esperando a IA). Uma regra com erro não para as demais
 * e vai para o fim da fila, para não travar o garimpo sempre na mesma pesquisa.
 */

/** Tempo padrão por execução: fica abaixo do limite de 60 s da Vercel (Hobby). */
export const DEFAULT_BUDGET_MS = 45_000;
/** Não começa uma regra nova com menos tempo que isso. */
const RULE_RESERVE_MS = 12_000;
/** Trava de uma regra: maior que uma execução inteira, para não ficar presa se o processo cair. */
const LOCK_MS = 90_000;
/** Reescrita de textos pelo Gemini no tempo que sobra. */
const TEXT_RESERVE_MS = 7_000;
const TEXT_CONCURRENCY = 2;
/** Curadoria pelo Gemini: só pede se sobrar esse tempo; a resposta tem no máximo AI_PICK_TIMEOUT_MS. */
const AI_PICK_RESERVE_MS = 10_000;
const AI_PICK_TIMEOUT_MS = 15_000;
/** Registros de pesquisa mais antigos que isso são apagados (só a tabela de monitoramento). */
const RUN_RETENTION_DAYS = 90;

type RuleWithCategory = SearchRule & { category: Category };

type JobContext = {
  creds: ShopeeCredentials;
  meter: RequestMeter;
  deadline: number;
  /** Categorias para distribuir os produtos da busca pelo prompt. */
  categories: Pick<Category, "id" | "name">[];
};

type RuleOutcome = {
  found: number;
  approved: number;
  imported: number;
  updated: number;
  duplicates: number;
  rediscounted: number;
  overLimit: number;
  /** Aprovados que o Gemini não escolheu. */
  aiRejected: number;
  /** Erro da curadoria pelo Gemini (a pesquisa seguiu sem ela). */
  aiError: string | null;
  pages: number;
  cacheHit: boolean;
  discarded: Record<DiscardReason, number>;
  /** Ofertas com texto padrão a reescrever pelo Gemini. */
  textQueue: string[];
};

async function mapWithConcurrency<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  const queue = [...items];
  const workers = Array.from({ length: Math.max(1, Math.min(limit, queue.length)) }, async () => {
    while (queue.length) await fn(queue.shift()!);
  });
  await Promise.all(workers);
}

/** Trava atômica: só um processo consegue pegar a regra até ela terminar (ou a trava vencer). */
async function acquireLock(ruleId: string) {
  const now = new Date();
  const { count } = await prisma.searchRule.updateMany({
    where: { id: ruleId, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
    data: { lockedUntil: new Date(now.getTime() + LOCK_MS) },
  });
  return count === 1;
}

const priceChanged = (a: { price: number; discountPercent: number }, b: { price: number; discountPercent: number }) =>
  Math.abs(a.price - b.price) >= 0.01 || a.discountPercent !== b.discountPercent;

/** Busca e avalia uma palavra-chave; pagina só enquanto faltar produto novo aprovado. */
async function searchRule(
  rule: RuleWithCategory,
  filters: Filters,
  settings: GarimpoSettings,
  ctx: { creds: ShopeeCredentials; meter: RequestMeter; deadline: number },
) {
  const products: ShopeeProduct[] = [];
  let pages = 0;
  let cacheHit = false;
  let existingIds = new Set<string>();

  for (let page = 1; page <= Math.max(1, settings.maxPages); page++) {
    if (page > 1 && ctx.deadline - Date.now() < RULE_RESERVE_MS) break; // sem tempo para outra página
    const res = await searchPage(rule.keyword, {
      creds: ctx.creds,
      meter: ctx.meter,
      maxAttempts: settings.maxAttempts,
      deadline: ctx.deadline,
      sortType: settings.sortType,
      page,
      cacheMinutes: settings.cacheMinutes,
    });
    pages++;
    cacheHit ||= res.cacheHit;
    products.push(...res.products);

    const { approved } = evaluateProducts(products, filters);
    // Duplicidade em lote: uma consulta por página, não uma por produto.
    const existing = await prisma.offer.findMany({
      where: { shopeeItemId: { in: approved.map((p) => p.itemId) } },
      select: { shopeeItemId: true },
    });
    existingIds = new Set(existing.map((e) => e.shopeeItemId));
    const freshApproved = approved.filter((p) => !existingIds.has(p.itemId)).length;
    if (freshApproved >= filters.maxResults || !res.hasNextPage) break;
  }

  return { products, pages, cacheHit };
}

async function processRule(
  rule: RuleWithCategory,
  settings: GarimpoSettings,
  ctx: JobContext,
): Promise<RuleOutcome> {
  const filters = resolveFilters(rule, rule.category, settings);
  const { products, pages, cacheHit } = await searchRule(rule, filters, settings, ctx);
  const evaluation = evaluateProducts(products, filters);
  const discarded = { ...evaluation.discarded };
  const approvedIds = evaluation.approved.map((p) => p.itemId);
  const now = new Date();

  // Dados atuais e último preço registrado, em lote.
  const [existing, history] = await Promise.all([
    prisma.offer.findMany({
      where: { shopeeItemId: { in: approvedIds } },
      select: {
        id: true,
        shopeeItemId: true,
        status: true,
        price: true,
        discountPercent: true,
        affiliateLink: true,
        category: { select: { name: true } },
      },
    }),
    prisma.priceHistory.findMany({
      where: { shopeeItemId: { in: approvedIds } },
      orderBy: { recordedAt: "desc" },
      distinct: ["shopeeItemId"],
      select: { shopeeItemId: true, price: true, discountPercent: true },
    }),
  ]);
  const existingById = new Map(existing.map((o) => [o.shopeeItemId, o]));
  const lastPrice = new Map(history.map((h) => [h.shopeeItemId, { price: Number(h.price), discountPercent: h.discountPercent }]));
  const cameBack = (p: ShopeeProduct) => {
    const last = lastPrice.get(p.itemId);
    return !!last && last.discountPercent < filters.minDiscount && p.discountPercent >= filters.minDiscount;
  };

  const historyRows: Prisma.PriceHistoryCreateManyInput[] = [];
  const recordHistory = (p: ShopeeProduct) => {
    const last = lastPrice.get(p.itemId);
    if (!last || priceChanged(last, p)) {
      historyRows.push({
        shopeeItemId: p.itemId,
        price: p.price,
        originalPrice: p.originalPrice,
        discountPercent: p.discountPercent,
        commissionRate: p.commissionRate,
        recordedAt: now,
      });
    }
  };

  // ---- Já existentes: atualiza (não duplica) ----
  const textQueue: string[] = [];
  const updates: Prisma.PrismaPromise<unknown>[] = [];
  const touchedPending: string[] = [];
  let updated = 0;
  let rediscounted = 0;
  for (const p of evaluation.approved) {
    const o = existingById.get(p.itemId);
    if (!o) continue;
    recordHistory(p);
    const back = cameBack(p);
    if (back) rediscounted++;
    const changed = priceChanged({ price: Number(o.price), discountPercent: o.discountPercent }, p);

    if (o.status === "PENDING" && changed) {
      // O texto cita o preço: volta para o texto padrão com o preço novo e entra na fila do Gemini.
      updates.push(
        prisma.offer.update({
          where: { id: o.id },
          data: {
            price: p.price,
            originalPrice: p.originalPrice,
            discountPercent: p.discountPercent,
            commissionRate: p.commissionRate,
            expiresAt: p.offerEndsAt,
            lastCheckedAt: now,
            ...(back && { rediscountedAt: now }),
            aiText: fallbackOfferText({
              title: p.productName,
              price: p.price,
              originalPrice: p.originalPrice,
              discountPercent: p.discountPercent,
              affiliateLink: o.affiliateLink,
              categoryName: o.category.name,
            }),
          },
        }),
      );
      textQueue.push(o.id);
      updated++;
    } else if (o.status === "PENDING" && !back) {
      touchedPending.push(o.id); // nada mudou: só registra a verificação (em lote)
    } else if (o.status === "PENDING") {
      updates.push(
        prisma.offer.update({
          where: { id: o.id },
          data: { lastCheckedAt: now, rediscountedAt: now, commissionRate: p.commissionRate },
        }),
      );
    } else if (back) {
      // Publicadas/descartadas mantêm preço e texto; só marcamos que voltou a ter desconto.
      updates.push(prisma.offer.update({ where: { id: o.id }, data: { rediscountedAt: now, commissionRate: p.commissionRate } }));
    }
  }
  if (touchedPending.length) {
    updates.push(prisma.offer.updateMany({ where: { id: { in: touchedPending } }, data: { lastCheckedAt: now } }));
  }

  // ---- Novos: limite por pesquisa só conta produtos novos ----
  const fresh = evaluation.approved.filter((p) => !existingById.has(p.itemId));
  // Cada produto novo entra na categoria da regra, salvo quando o Gemini diz outra (busca pelo prompt).
  const byName = new Map(ctx.categories.map((c) => [c.name.toLocaleLowerCase("pt-BR"), c]));
  const ruleCategory = { id: rule.categoryId, name: rule.category.name };
  const categoryFor = (name: string | null) =>
    (name && byName.get(name.toLocaleLowerCase("pt-BR"))) || ruleCategory;
  let selected = fresh.slice(0, filters.maxResults).map((product) => ({ product, category: ruleCategory }));
  let overLimit = fresh.length - selected.length;
  let aiRejected = 0;
  let aiError: string | null = null;

  // Curadoria: o Gemini escolhe, entre os novos aprovados, os que melhor atendem ao critério.
  const criteria = settings.aiPickPrompt.trim();
  if (settings.aiPickEnabled && criteria && fresh.length && ctx.deadline - Date.now() > AI_PICK_RESERVE_MS) {
    const pool = fresh.slice(0, AI_PICK_MAX_CANDIDATES);
    try {
      const picked = await pickBestProducts(
        {
          criteria,
          keyword: rule.keyword,
          categoryName: rule.category.name,
          max: filters.maxResults,
          candidates: pool,
          ...(rule.fromPrompt && { categories: ctx.categories.map((c) => c.name).filter((n) => n !== GENERAL_CATEGORY) }),
        },
        Math.min(AI_PICK_TIMEOUT_MS, ctx.deadline - Date.now() - 5_000),
      );
      selected = picked.map((p) => ({ product: p.product, category: categoryFor(p.categoryName) }));
      aiRejected = pool.length - picked.length;
      overLimit = fresh.length - pool.length;
    } catch (err) {
      aiError = err instanceof Error ? err.message : String(err);
      console.error("[garimpo] curadoria do Gemini falhou; seguindo sem ela:", aiError);
    }
  }

  const rows: Prisma.OfferCreateManyInput[] = [];
  for (const { product: p, category } of selected) {
    let affiliateLink = p.offerLink;
    if (!affiliateLink) {
      // A busca normalmente já traz o link de afiliado; só gera um se vier vazio.
      try {
        affiliateLink = await generateShortLink(p.itemId, {
          shopId: p.shopId,
          originUrl: p.productLink,
          meter: ctx.meter,
          maxAttempts: settings.maxAttempts,
        });
      } catch {
        discarded.noLink++;
        continue;
      }
    }
    const id = randomUUID();
    rows.push({
      id,
      categoryId: category.id,
      shopeeItemId: p.itemId,
      title: p.productName,
      price: p.price,
      originalPrice: p.originalPrice,
      discountPercent: p.discountPercent,
      commissionRate: p.commissionRate,
      imageUrl: p.imageUrl,
      affiliateLink,
      aiText: fallbackOfferText({
        title: p.productName,
        price: p.price,
        originalPrice: p.originalPrice,
        discountPercent: p.discountPercent,
        affiliateLink,
        categoryName: category.name,
      }),
      status: "PENDING",
      expiresAt: p.offerEndsAt,
      lastCheckedAt: now,
      rediscountedAt: cameBack(p) ? now : null,
    });
    textQueue.push(id);
    recordHistory(p);
  }

  // Gravações em lote, numa transação só.
  const [created] = await prisma.$transaction([
    prisma.offer.createMany({ data: rows, skipDuplicates: true }), // skipDuplicates: corrida com outro worker
    ...(historyRows.length ? [prisma.priceHistory.createMany({ data: historyRows })] : []),
    ...updates,
  ]);
  const imported = (created as Prisma.BatchPayload).count;
  rediscounted += rows.filter((r) => r.rediscountedAt).length;

  return {
    found: products.length,
    approved: evaluation.approved.length,
    imported,
    updated,
    duplicates: existingById.size + (rows.length - imported),
    rediscounted,
    overLimit,
    aiRejected,
    aiError,
    pages,
    cacheHit,
    discarded,
    textQueue,
  };
}

/** Reescreve com o Gemini os textos padrão das ofertas desta execução, no tempo que sobra. */
async function upgradeTexts(ids: string[], deadline: number) {
  let upgraded = 0;
  let geminiDown = false;
  const where = { status: "PENDING" as const, aiText: { startsWith: FALLBACK_MARKER } };
  // Primeiro as desta execução; se sobrar tempo, as que ficaram com texto padrão antes.
  const current = await prisma.offer.findMany({
    where: { ...where, id: { in: ids } },
    include: { category: { select: { name: true } } },
  });
  const backlog = await prisma.offer.findMany({
    where: { ...where, id: { notIn: ids } },
    include: { category: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  const offers = [...current, ...backlog];
  await mapWithConcurrency(offers, TEXT_CONCURRENCY, async (o) => {
    if (geminiDown || deadline - Date.now() < TEXT_RESERVE_MS) return;
    try {
      const aiText = await generateOfferText({
        title: o.title,
        price: Number(o.price),
        originalPrice: o.originalPrice ? Number(o.originalPrice) : null,
        discountPercent: o.discountPercent,
        affiliateLink: o.affiliateLink,
        categoryName: o.category.name,
      });
      await prisma.offer.update({ where: { id: o.id }, data: { aiText } });
      upgraded++;
    } catch {
      geminiDown = true; // fora do ar/limite: o resto fica para "Refazer textos padrão"
    }
  });
  return upgraded;
}

/**
 * Executa o garimpo dentro de um orçamento de tempo. Mantém a assinatura antiga
 * (usada pelo cron e pelo botão "Buscar agora", que chama de novo enquanto sobrar regra).
 */
export async function runFetchOffers(
  opts: {
    ruleId?: string;
    budgetMs?: number;
    /** Só regras que não rodaram desde esse instante (início da janela do garimpo agendado). */
    notRunSince?: Date;
  } = {},
): Promise<FetchRunSummary> {
  const startedAt = Date.now();
  const deadline = startedAt + (opts.budgetMs ?? DEFAULT_BUDGET_MS);
  const batchId = randomUUID();

  const [settings, creds] = await Promise.all([getGarimpoSettings(), getShopeeCredentials()]);

  // Busca pelo prompt: gera as palavras-chave de novo se o prompt mudou.
  const promptMode = isPromptSearch(settings);
  let promptError: string | null = null;
  if (promptMode && !opts.ruleId) {
    try {
      await syncPromptRules(settings);
    } catch (err) {
      promptError = err instanceof Error ? err.message : String(err);
      console.error("[garimpo] não deu para gerar as buscas do prompt:", promptError);
    }
  }

  const [rules, categories] = await Promise.all([
    prisma.searchRule.findMany({
      where: opts.ruleId
        ? { id: opts.ruleId }
        : {
            isActive: true,
            fromPrompt: promptMode, // só pelo prompt, ou só as regras manuais
            ...(opts.notRunSince && { OR: [{ lastRunAt: null }, { lastRunAt: { lt: opts.notRunSince } }] }),
          },
      include: { category: true },
      orderBy: [{ lastRunAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
    }),
    promptMode
      ? ensureGeneralCategory().then(() => prisma.category.findMany({ select: { id: true, name: true } }))
      : Promise.resolve([]),
  ]);

  const summary: FetchRunSummary = {
    rulesProcessed: 0,
    rulesRemaining: 0,
    rulesLocked: 0,
    found: 0,
    approved: 0,
    created: 0,
    updated: 0,
    skipped: 0,
    discarded: 0,
    apiRequests: 0,
    cacheHits: 0,
    textsUpgraded: 0,
    aiPickErrors: 0,
    durationMs: 0,
    errors: promptError ? [{ ruleId: "prompt", keyword: "prompt da busca", message: promptError }] : [],
  };
  const textQueue: string[] = [];
  const queue = [...rules];

  await mapWithConcurrency(
    Array.from({ length: Math.max(1, settings.concurrency) }, (_, i) => i),
    settings.concurrency,
    async () => {
      while (queue.length) {
        if (deadline - Date.now() < RULE_RESERVE_MS) return;
        const rule = queue.shift()!;
        if (!(await acquireLock(rule.id))) {
          summary.rulesLocked++; // já está rodando em outro processo (cron x "Buscar agora")
          continue;
        }

        const meter: RequestMeter = { requests: 0, rateLimited: 0 };
        const t0 = Date.now();
        let outcome: RuleOutcome | null = null;
        let error: string | null = null;
        try {
          outcome = await processRule(rule, settings, { creds, meter, deadline, categories });
        } catch (err) {
          if (err instanceof ShopeeTimeBudgetError) {
            // Acabou o tempo no meio: devolve para a fila sem marcar como executada.
            await prisma.searchRule.update({ where: { id: rule.id }, data: { lockedUntil: null } });
            summary.apiRequests += meter.requests;
            queue.unshift(rule);
            return;
          }
          error = err instanceof Error ? err.message : String(err);
        }

        const durationMs = Date.now() - t0;
        const d = outcome?.discarded ?? emptyDiscards();
        const status = error ? "ERROR" : "SUCCESS";
        await prisma.$transaction([
          prisma.searchRun.create({
            data: {
              batchId,
              ruleId: rule.id,
              categoryId: rule.categoryId,
              keyword: rule.keyword,
              startedAt: new Date(t0),
              durationMs,
              status,
              error: error?.slice(0, 500),
              apiRequests: meter.requests,
              cacheHit: outcome?.cacheHit ?? false,
              pages: outcome?.pages ?? 0,
              found: outcome?.found ?? 0,
              approved: outcome?.approved ?? 0,
              imported: outcome?.imported ?? 0,
              updated: outcome?.updated ?? 0,
              rediscounted: outcome?.rediscounted ?? 0,
              discardDiscount: d.discount,
              discardCommission: d.commission,
              discardStock: d.stock,
              discardDuplicate: outcome?.duplicates ?? 0,
              discardIncomplete: d.incomplete,
              discardInvalidPrice: d.invalidPrice,
              discardNoLink: d.noLink,
              discardOverLimit: outcome?.overLimit ?? 0,
              discardAi: outcome?.aiRejected ?? 0,
            },
          }),
          // Com erro também anda a fila (lastRunAt), senão a mesma pesquisa travaria o garimpo.
          prisma.searchRule.update({
            where: { id: rule.id },
            data: {
              lastRunAt: new Date(),
              lockedUntil: null,
              lastStatus: status,
              lastError: error?.slice(0, 500) ?? null,
              lastDurationMs: durationMs,
              lastFound: outcome?.found ?? 0,
              lastImported: outcome?.imported ?? 0,
            },
          }),
        ]);

        summary.apiRequests += meter.requests;
        if (error) {
          summary.errors.push({ ruleId: rule.id, keyword: rule.keyword, message: error });
          continue;
        }
        const o = outcome!;
        summary.rulesProcessed++;
        summary.found += o.found;
        summary.approved += o.approved;
        summary.created += o.imported;
        summary.updated += o.updated;
        summary.skipped += o.duplicates;
        summary.discarded += Object.values(o.discarded).reduce((a, b) => a + b, 0) + o.overLimit + o.aiRejected;
        if (o.aiError) summary.aiPickErrors++;
        if (o.cacheHit) summary.cacheHits++;
        textQueue.push(...o.textQueue);
      }
    },
  );

  summary.rulesRemaining = queue.length;
  if (deadline - Date.now() > TEXT_RESERVE_MS) {
    summary.textsUpgraded = await upgradeTexts(textQueue, deadline);
  }

  // Limpeza barata (índices em fetchedAt/startedAt).
  await Promise.all([
    pruneSearchCache(Math.max(60, settings.cacheMinutes * 2)),
    prisma.searchRun.deleteMany({ where: { startedAt: { lt: new Date(Date.now() - RUN_RETENTION_DAYS * 86_400_000) } } }),
  ]).catch(() => undefined);

  summary.durationMs = Date.now() - startedAt;
  return summary;
}
