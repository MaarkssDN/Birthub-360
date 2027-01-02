import { randomUUID } from 'node:crypto';
import { hashPasswordArgon2id } from '../src/lib/auth/password-hash.js';
import { prisma } from '../src/lib/prisma.js';
import { requestContext } from '../src/lib/async-context.js';
import { assertSeedNotProduction } from './lib/prodGuard.js';
import type { UserRole } from '@prisma/client';

const ORG_NAME = 'Birth Hub 360';
// ADMIN_EMAIL é obrigatório e sem default: o login do administrador único é
// identificador operacional real e não fica versionado no repo (auditoria PII
// Gael 06, 2027-01-01). Sem ADMIN_EMAIL válido o seed falha fechado, antes de
// conectar, no mesmo padrão de INITIAL_ADMIN_PASSWORD.
function getAdminEmail(): string {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(
      'ADMIN_EMAIL é obrigatória e deve ser um e-mail válido para configurar o administrador. Defina-a apenas no ambiente seguro de execução.',
    );
  }
  return email;
}
const ADMIN_EMAIL = getAdminEmail();
const DEFAULT_ADMIN_NAME = process.env.ADMIN_NAME?.trim() || 'Admin Demo';
const DEFAULT_ADMIN_ROLE: UserRole = 'ADMIN';
const MIN_ADMIN_PASSWORD_LENGTH = 16;

function getAdminPassword(): string {
  const password = process.env.INITIAL_ADMIN_PASSWORD?.trim();

  if (!password) {
    throw new Error(
      'INITIAL_ADMIN_PASSWORD é obrigatória para configurar o administrador. Defina-a apenas no ambiente seguro de execução.',
    );
  }

  if (password.length < MIN_ADMIN_PASSWORD_LENGTH) {
    throw new Error(
      `INITIAL_ADMIN_PASSWORD deve ter pelo menos ${MIN_ADMIN_PASSWORD_LENGTH} caracteres.`,
    );
  }

  return password;
}

async function main() {
  // B-06: sem bypass. Bootstrap de admin em produção é proposta separada.
  assertSeedNotProduction('seed-team');
  requestContext.enterWith({ bypassRls: true });

  const adminPassword = getAdminPassword();

  const org = await prisma.organization.upsert({
    where: { name: ORG_NAME },
    update: {},
    create: { name: ORG_NAME },
  });
  console.log(`Organização: ${org.name} (${org.id})`);

  const passwordHash = await hashPasswordArgon2id(adminPassword);

  // 1. Cria ou atualiza o usuário único administrador.
  const user = await prisma.user.upsert({
    where: { email: ADMIN_EMAIL },
    update: {
      name: DEFAULT_ADMIN_NAME,
      role: DEFAULT_ADMIN_ROLE,
      organizationId: org.id,
      emailVerified: true,
      mustChangePassword: false,
    },
    create: {
      name: DEFAULT_ADMIN_NAME,
      email: ADMIN_EMAIL,
      role: DEFAULT_ADMIN_ROLE,
      organizationId: org.id,
      emailVerified: true,
      mustChangePassword: false,
    },
  });

  const existingAccounts = await prisma.account.findMany({
    where: { userId: user.id, providerId: 'credential' },
    orderBy: { createdAt: 'asc' },
  });

  if (existingAccounts.length > 0) {
    const [primary, ...duplicates] = existingAccounts;
    await prisma.account.update({
      where: { id: primary.id },
      data: { password: passwordHash },
    });
    if (duplicates.length > 0) {
      await prisma.account.deleteMany({
        where: { id: { in: duplicates.map((account) => account.id) } },
      });
    }
  } else {
    await prisma.account.create({
      data: {
        id: randomUUID(),
        userId: user.id,
        accountId: user.id,
        providerId: 'credential',
        password: passwordHash,
      },
    });
  }

  console.log(
    `OK  ${user.role.padEnd(10)} ${user.email} (usuário principal configurado com sucesso)`,
  );

  // B-06: este seed nunca deleta os demais usuários. Remoção de usuários é
  // operação administrativa separada, fora do delta de seeds.
  console.log('Demais usuários preservados (seed não deleta usuários).');

  console.log('\n========================================');
  console.log(`Usuário único ativo: ${ADMIN_EMAIL}`);
  console.log(`Role: ${DEFAULT_ADMIN_ROLE}`);
  console.log('Senha: configurada por INITIAL_ADMIN_PASSWORD (valor não exibido).');
  console.log('========================================\n');
}

main()
  .catch((error) => {
    console.error('Erro ao configurar usuário único:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
