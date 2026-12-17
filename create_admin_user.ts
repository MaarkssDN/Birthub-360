import { hashPassword } from 'better-auth/crypto';
import { prisma } from './src/lib/prisma.js';
import { assertProductionGuard } from './scripts/lib/prodGuard.js';

async function createAdminUser() {
  assertProductionGuard('create_admin_user');
  const initialPassword = process.env.ADMIN_INITIAL_PASSWORD;
  if (!initialPassword) {
    throw new Error('Defina ADMIN_INITIAL_PASSWORD no ambiente antes de executar este script.');
  }

  try {
    const org = await prisma.organization.upsert({
      where: { id: 'org_admin' },
      update: {},
      create: {
        id: 'org_admin',
        name: 'Birth Hub 360 Admin',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    console.log('Organização criada:', org.id);

    // Hash do Better Auth (scrypt): bcrypt aqui gerava credencial que o login não aceita.
    const passwordHash = await hashPassword(initialPassword);

    const user = await prisma.user.upsert({
      where: { email: 'marcelo@birthub360.online' },
      // Idempotente de verdade: reexecutar atualiza hash/papel em vez de ignorar em silêncio.
      update: { passwordHash, role: 'ADMIN', organizationId: org.id, emailVerified: true },
      create: {
        id: 'user_admin_001',
        name: 'Marcelin Admin',
        email: 'marcelo@birthub360.online',
        passwordHash,
        organizationId: 'org_admin',
        emailVerified: true,
        role: 'ADMIN',
        mustChangePassword: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    const existingAccount = await prisma.account.findFirst({
      where: { userId: user.id, providerId: 'credential' },
    });
    if (existingAccount) {
      await prisma.account.update({
        where: { id: existingAccount.id },
        data: { password: passwordHash },
      });
    } else {
      await prisma.account.create({
        data: {
          id: `account_${user.id}`,
          userId: user.id,
          accountId: user.id,
          providerId: 'credential',
          password: passwordHash,
        },
      });
    }
    console.log('Usuário criado/atualizado:', user.email);
  } catch (error) {
    console.error('Erro:', error);
  } finally {
    await prisma.$disconnect();
  }
}

void createAdminUser();
