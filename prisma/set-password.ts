/**
 * Troca a senha de um usuário do dashboard.
 * Uso: npm run user:password -- seu@email.com "NovaSenhaForte123!"
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const [email, password] = process.argv.slice(2);
  if (!email || !password) throw new Error('Uso: npm run user:password -- email@exemplo.com "NovaSenha"');
  if (password.length < 10) throw new Error("Use uma senha com pelo menos 10 caracteres");

  const user = await prisma.user.update({
    where: { email: email.toLowerCase() },
    data: { passwordHash: await bcrypt.hash(password, 12) },
    select: { email: true },
  });
  console.log(`Senha atualizada para ${user.email}`);
}

main()
  .catch((e) => {
    console.error(e.code === "P2025" ? "Usuário não encontrado" : e.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
