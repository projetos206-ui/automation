/**
 * Cadastra categorias populares da Shopee Brasil e regras de busca para cada uma.
 * Idempotente: não duplica categorias (por nome) nem regras (por categoria + palavra-chave).
 *
 * Rodar: npm run db:seed-rules
 *
 * As buscas usam sortType = mais vendidos (ver shopeeClient), então cada regra
 * traz os produtos mais comprados daquela palavra-chave que tenham o desconto mínimo.
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

type RuleSeed = { keyword: string; minDiscount?: number };
type CategorySeed = { name: string; color: string; minDiscount: number; rules: RuleSeed[] };

const MAX_RESULTS = 8;

const data: CategorySeed[] = [
  // Categorias já existentes
  {
    name: "Eletrônicos",
    color: "#2563eb",
    minDiscount: 30,
    rules: [
      { keyword: "fone de ouvido bluetooth" },
      { keyword: "smartwatch" },
      { keyword: "caixa de som bluetooth" },
      { keyword: "carregador turbo" },
      { keyword: "power bank" },
      { keyword: "capinha celular", minDiscount: 40 },
    ],
  },
  {
    name: "Casa",
    color: "#16a34a",
    minDiscount: 30,
    rules: [
      { keyword: "air fryer", minDiscount: 20 },
      { keyword: "organizador" },
      { keyword: "jogo de cama" },
      { keyword: "utensílios de cozinha" },
      { keyword: "luminária led" },
      { keyword: "mop giratório" },
    ],
  },
  {
    name: "Beleza",
    color: "#db2777",
    minDiscount: 30,
    rules: [
      { keyword: "kit maquiagem" },
      { keyword: "perfume" },
      { keyword: "sérum facial" },
      { keyword: "protetor solar" },
      { keyword: "secador de cabelo", minDiscount: 25 },
      { keyword: "escova alisadora", minDiscount: 25 },
    ],
  },

  // Novas categorias (mais compradas/buscadas)
  {
    name: "Moda Feminina",
    color: "#c026d3",
    minDiscount: 35,
    rules: [
      { keyword: "vestido feminino" },
      { keyword: "conjunto feminino" },
      { keyword: "biquíni" },
      { keyword: "bolsa feminina" },
      { keyword: "legging" },
    ],
  },
  {
    name: "Moda Masculina",
    color: "#1e3a8a",
    minDiscount: 35,
    rules: [
      { keyword: "camiseta masculina" },
      { keyword: "bermuda masculina" },
      { keyword: "camisa polo" },
      { keyword: "relógio masculino" },
    ],
  },
  {
    name: "Calçados",
    color: "#92400e",
    minDiscount: 30,
    rules: [
      { keyword: "tênis masculino" },
      { keyword: "tênis feminino" },
      { keyword: "sandália feminina" },
      { keyword: "chinelo" },
    ],
  },
  {
    name: "Esporte e Fitness",
    color: "#0891b2",
    minDiscount: 30,
    rules: [
      { keyword: "garrafa térmica" },
      { keyword: "roupa academia" },
      { keyword: "tapete yoga" },
      { keyword: "elástico extensor" },
    ],
  },
  {
    name: "Bebês e Infantil",
    color: "#f59e0b",
    minDiscount: 30,
    rules: [
      { keyword: "brinquedo educativo" },
      { keyword: "roupa infantil" },
      { keyword: "kit body bebê" },
      { keyword: "boneca" },
    ],
  },
  {
    name: "Pet",
    color: "#65a30d",
    minDiscount: 20,
    rules: [
      { keyword: "cama pet" },
      { keyword: "brinquedo cachorro" },
      { keyword: "arranhador gato" },
      { keyword: "coleira" },
    ],
  },
  {
    name: "Games",
    color: "#7c3aed",
    minDiscount: 20,
    rules: [
      { keyword: "headset gamer" },
      { keyword: "mouse gamer" },
      { keyword: "teclado mecânico" },
      { keyword: "controle sem fio" },
    ],
  },
];

async function main() {
  let newCategories = 0;
  let newRules = 0;
  let existingRules = 0;

  for (const c of data) {
    const existing = await prisma.category.findUnique({ where: { name: c.name } });
    const category = existing ?? (await prisma.category.create({ data: { name: c.name, color: c.color } }));
    if (!existing) newCategories++;

    for (const r of c.rules) {
      const found = await prisma.searchRule.findFirst({
        where: { categoryId: category.id, keyword: { equals: r.keyword, mode: "insensitive" } },
      });
      if (found) {
        existingRules++;
        continue;
      }
      await prisma.searchRule.create({
        data: {
          categoryId: category.id,
          keyword: r.keyword,
          minDiscount: r.minDiscount ?? c.minDiscount,
          minCommission: 0,
          maxResults: MAX_RESULTS,
          isActive: true,
        },
      });
      newRules++;
    }
  }

  const totals = await Promise.all([prisma.category.count(), prisma.searchRule.count({ where: { isActive: true } })]);
  console.log(
    `Categorias novas: ${newCategories} | Regras novas: ${newRules} (já existiam: ${existingRules}) | ` +
      `Total: ${totals[0]} categorias, ${totals[1]} regras ativas`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
