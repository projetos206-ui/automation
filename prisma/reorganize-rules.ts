/**
 * Reorganiza as palavras-chave nas 15 categorias do garimpo. Idempotente.
 *   npm run db:reorganize           → só mostra o que mudaria
 *   npm run db:reorganize -- --apply → aplica (faça `npm run db:backup` antes)
 *
 * Regras mudam de categoria, têm erro de digitação ou termo vago corrigido, viram duas
 * quando juntavam produtos diferentes, e as repetidas (lista DELETES) são excluídas.
 * Os filtros das regras ficam em branco (herdam o padrão: 15% / 3% / 15 produtos).
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const APPLY = process.argv.includes("--apply");

const CATEGORIES: { name: string; color: string; renameFrom?: string }[] = [
  { name: "Beleza", color: "#db2777" },
  { name: "Moda Feminina", color: "#e11d48" },
  { name: "Moda Masculina", color: "#2563eb" },
  { name: "Acessórios e Bijuterias", color: "#ca8a04" },
  { name: "Calçados", color: "#9a3412" },
  { name: "Casa e Cozinha", color: "#16a34a", renameFrom: "Casa" },
  { name: "Eletrônicos", color: "#0891b2" },
  { name: "Games", color: "#7c3aed" },
  { name: "Bebês e Infantil", color: "#f59e0b" },
  { name: "Esporte e Fitness", color: "#0d9488" },
  { name: "Pet", color: "#a16207" },
  { name: "Automotivo", color: "#475569" },
  { name: "Móveis e Decoração", color: "#65a30d", renameFrom: "Móveis e decorações" },
  { name: "Viagem e Acessórios", color: "#0284c7", renameFrom: "Viagem e acessórios" },
  { name: "Papelaria e Escritório", color: "#6366f1", renameFrom: "Papelaria e escritório" },
];

/** Palavra-chave atual → categoria correta (e motivo). */
const MOVES: { keyword: string; to: string; why: string }[] = [
  { keyword: "Colar de prata ou ouro", to: "Acessórios e Bijuterias", why: "joia, não é beleza" },
  { keyword: "brincos", to: "Acessórios e Bijuterias", why: "bijuteria" },
  { keyword: "cordões e aneis", to: "Acessórios e Bijuterias", why: "bijuteria" },
  { keyword: "bicicleta infantil", to: "Bebês e Infantil", why: "brinquedo infantil, estava em Beleza" },
  { keyword: "hub USB", to: "Eletrônicos", why: "eletrônico, estava em Casa" },
  { keyword: "bolsa feminina", to: "Acessórios e Bijuterias", why: "acessório" },
  { keyword: "bolsa transversal", to: "Acessórios e Bijuterias", why: "acessório" },
  { keyword: "carteira feminina", to: "Acessórios e Bijuterias", why: "acessório" },
  { keyword: "carteira masculina", to: "Acessórios e Bijuterias", why: "acessório" },
  { keyword: "boné masculino", to: "Acessórios e Bijuterias", why: "acessório" },
  { keyword: "relógio masculino", to: "Acessórios e Bijuterias", why: "acessório" },
  { keyword: "relógio digital masculino", to: "Acessórios e Bijuterias", why: "acessório" },
  { keyword: "mochila masculina", to: "Acessórios e Bijuterias", why: "acessório" },
  { keyword: "sandália rasteira", to: "Calçados", why: "calçado, estava em Moda Feminina" },
  { keyword: "tênis casual masculino", to: "Calçados", why: "calçado, estava em Moda Masculina" },
  { keyword: "cadeira de escritório", to: "Papelaria e Escritório", why: "item de escritório" },
];

/** Erros de digitação que atrapalham a busca. */
const RENAMES: { from: string; to: string; why?: string }[] = [
  { from: "Pijama infatil", to: "pijama infantil" },
  { from: "shampoo e condicionado", to: "shampoo e condicionador" },
  // Termos vagos demais (traziam produto aleatório) → termo específico.
  { from: "algodão", to: "algodão demaquilante", why: "termo vago" },
  { from: "organizador", to: "organizador de gaveta", why: "termo vago" },
  { from: "tvs", to: "smart tv", why: "termo vago" },
  { from: "Moda plus", to: "plus size feminino", why: "termo vago" },
  { from: "Colar de prata ou ouro", to: "colar feminino", why: "termo vago" },
  { from: "óleo capilar e corporal", to: "óleo capilar", why: "termo vago" },
];

/** Uma palavra-chave com dois produtos diferentes vira duas (a original é renomeada para a 1ª). */
const SPLITS: { from: string; parts: { keyword: string; category: string }[] }[] = [
  {
    from: "Chuteiras, bolas de futebol",
    parts: [
      { keyword: "chuteira", category: "Calçados" },
      { keyword: "bola de futebol", category: "Esporte e Fitness" },
    ],
  },
  {
    from: "Esmaltes, algodão",
    parts: [
      { keyword: "esmaltes", category: "Beleza" },
      { keyword: "algodão", category: "Beleza" },
    ],
  },
  {
    from: "Tenis de mesa, pedal, corrida",
    parts: [
      { keyword: "raquete tênis de mesa", category: "Esporte e Fitness" },
      { keyword: "tênis de corrida", category: "Esporte e Fitness" },
    ],
  },
  {
    from: "saltos e rasterinhas",
    parts: [
      { keyword: "salto alto", category: "Calçados" },
      { keyword: "rasteirinha", category: "Calçados" },
    ],
  },
  {
    from: "cordões e aneis",
    parts: [
      { keyword: "cordão", category: "Acessórios e Bijuterias" },
      { keyword: "anel feminino", category: "Acessórios e Bijuterias" },
    ],
  },
  {
    from: "Tênis e sandálias infantis",
    parts: [
      { keyword: "tênis infantil", category: "Bebês e Infantil" },
      { keyword: "sandália infantil", category: "Bebês e Infantil" },
    ],
  },
  {
    from: "eletrodomésticos",
    parts: [
      { keyword: "liquidificador", category: "Casa e Cozinha" },
      { keyword: "cafeteira", category: "Casa e Cozinha" },
    ],
  },
];

/**
 * Pesquisas repetidas: a regra é excluída só se a que fica (keep) existir.
 * As ofertas já encontradas continuam salvas (pertencem à categoria, não à regra).
 */
const DELETES: { keyword: string; keep: string }[] = [
  { keyword: "perfumes", keep: "perfume" },
  { keyword: "Vestidos", keep: "vestido feminino" },
  { keyword: "Vestidos alinhados", keep: "vestido feminino" },
  { keyword: "conjunto de panelas", keep: "jogo de panelas antiaderente" },
  { keyword: "roupas esportivas", keep: "roupa academia" },
  { keyword: "creme capilar", keep: "máscara capilar" },
  { keyword: "creme de hidratação", keep: "hidratante corporal" },
  { keyword: "brinquedos", keep: "brinquedo educativo" },
];

const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

async function main() {
  console.log(APPLY ? "== APLICANDO ==" : "== SIMULAÇÃO (use --apply para gravar) ==");
  const log = (msg: string) => console.log(`${APPLY ? "✔" : "•"} ${msg}`);

  // 1. Categorias: renomeia as antigas e cria as que faltam.
  const catId = new Map<string, string>();
  for (const c of CATEGORIES) {
    let row = await prisma.category.findUnique({ where: { name: c.name } });
    if (!row && c.renameFrom) {
      const old = await prisma.category.findUnique({ where: { name: c.renameFrom } });
      if (old) {
        log(`categoria "${c.renameFrom}" → "${c.name}"`);
        row = APPLY ? await prisma.category.update({ where: { id: old.id }, data: { name: c.name } }) : old;
      }
    }
    if (!row) {
      log(`nova categoria "${c.name}"`);
      row = APPLY ? await prisma.category.create({ data: { name: c.name, color: c.color } }) : null;
    }
    if (row) catId.set(c.name, row.id);
  }

  const rules = await prisma.searchRule.findMany({ include: { category: { select: { name: true } } } });
  const byKeyword = (k: string) => rules.filter((r) => r.keyword === k);
  const target = (name: string) => catId.get(name) ?? `(nova: ${name})`;

  // 2. Mudanças de categoria.
  for (const m of MOVES) {
    for (const r of byKeyword(m.keyword)) {
      if (r.category.name === m.to) continue;
      log(`"${r.keyword}": ${r.category.name} → ${m.to} (${m.why})`);
      if (APPLY) await prisma.searchRule.update({ where: { id: r.id }, data: { categoryId: target(m.to) } });
    }
  }

  // 3. Erros de digitação.
  for (const rn of RENAMES) {
    for (const r of byKeyword(rn.from)) {
      log(`"${rn.from}" → "${rn.to}" (${rn.why ?? "erro de digitação"})`);
      if (APPLY) await prisma.searchRule.update({ where: { id: r.id }, data: { keyword: rn.to } });
    }
  }

  // 4. Palavras-chave compostas.
  for (const sp of SPLITS) {
    for (const r of byKeyword(sp.from)) {
      const [first, ...rest] = sp.parts;
      log(`"${sp.from}" → ${sp.parts.map((p) => `"${p.keyword}" (${p.category})`).join(" + ")}`);
      if (!APPLY) continue;
      await prisma.searchRule.update({ where: { id: r.id }, data: { keyword: first.keyword, categoryId: target(first.category) } });
      for (const p of rest) {
        const exists = await prisma.searchRule.findFirst({ where: { keyword: p.keyword } });
        if (!exists) {
          await prisma.searchRule.create({
            data: { keyword: p.keyword, categoryId: target(p.category), isActive: r.isActive },
          });
        }
      }
    }
  }

  // 4b. Exclusão das repetidas.
  for (const d of DELETES) {
    const keep = byKeyword(d.keep)[0];
    for (const r of byKeyword(d.keyword)) {
      if (!keep) {
        console.log(`  ! "${d.keyword}" mantida: "${d.keep}" não existe`);
        continue;
      }
      if (keep.isActive || r.isActive) {
        // Se a excluída estava ativa, a que fica herda o "ativa".
        if (r.isActive && !keep.isActive && APPLY) await prisma.searchRule.update({ where: { id: keep.id }, data: { isActive: true } });
      }
      log(`excluir "${r.keyword}" (${r.category.name}) — repetida de "${d.keep}"`);
      if (APPLY) await prisma.searchRule.delete({ where: { id: r.id } });
    }
  }

  // 5. Filtros: em branco = herdam o padrão (15% desconto, 3% comissão, 15 produtos).
  const withOwn = rules.filter((r) => r.minDiscount != null || r.minCommission != null || r.maxResults != null).length;
  // Só com --reset-filters: senão apagaria filtros próprios definidos depois.
  if (process.argv.includes("--reset-filters")) {
    log(`${withOwn} regra(s) passam a usar os filtros padrão (valores antigos ficam no backup)`);
    if (APPLY) await prisma.searchRule.updateMany({ data: { minDiscount: null, minCommission: null, maxResults: null } });
  } else if (withOwn) {
    console.log(`  (${withOwn} regra(s) têm filtro próprio e foram mantidas; use --reset-filters para voltar ao padrão)`);
  }

  // 6. Relatório: possíveis redundâncias (só aviso; nada é desativado automaticamente).
  const after = await prisma.searchRule.findMany({ include: { category: { select: { name: true } } } });
  const groups = new Map<string, string[]>();
  for (const r of after) {
    const k = norm(r.keyword).replace(/s\b/g, ""); // ignora plural simples
    groups.set(k, [...(groups.get(k) ?? []), `"${r.keyword}" (${r.category.name})`]);
  }
  const dups = [...groups.values()].filter((g) => g.length > 1);
  if (dups.length) {
    console.log("\nPossíveis pesquisas repetidas (avalie e desative uma, se quiser):");
    for (const g of dups) console.log(`  - ${g.join(" / ")}`);
  }
  const compound = after.filter((r) => /,/.test(r.keyword));
  if (compound.length) {
    console.log("\nPalavras-chave com vírgula (a busca da Shopee trata como uma frase só):");
    for (const r of compound) console.log(`  - "${r.keyword}" (${r.category.name})`);
  }

  const counts = await prisma.category.findMany({ include: { _count: { select: { rules: true } } }, orderBy: { name: "asc" } });
  console.log("\nRegras por categoria:");
  for (const c of counts) console.log(`  ${c.name}: ${c._count.rules}`);
  console.log(`Total: ${after.length} regra(s), ${after.filter((r) => r.isActive).length} ativa(s)`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
