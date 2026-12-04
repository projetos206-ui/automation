/**
 * Backup completo do banco em JSON (uma pasta por execução em ./backups, fora do git).
 * Uso: npm run db:backup
 * Contém hashes de senha e credenciais criptografadas: guarde a pasta com cuidado.
 */
import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = join(process.cwd(), "backups", stamp);
  mkdirSync(dir, { recursive: true });

  // Tabelas consultadas por SQL para funcionar antes e depois de qualquer migração.
  const tables = (await prisma.$queryRawUnsafe<{ tablename: string }[]>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
  )).map((t) => t.tablename);

  for (const table of tables) {
    const rows = await prisma.$queryRawUnsafe<unknown[]>(`SELECT * FROM "${table.replace(/"/g, "")}"`);
    writeFileSync(join(dir, `${table}.json`), JSON.stringify(rows, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
    console.log(`${table}: ${rows.length} linha(s)`);
  }
  console.log(`Backup salvo em ${dir}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
