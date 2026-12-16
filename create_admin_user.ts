import bcrypt from 'bcrypt';
import { prisma } from './src/lib/prisma.js';
import { assertAdminBootstrapProduction, isProductionTarget } from './scripts/lib/production-guard.js';
import { logAuditEvent, resolveScriptActor } from './scripts/lib/script-audit.js';

async function createAdminUser() {
  const initialPassword = process.env.ADMIN_INITIAL_PASSWORD;
  if (!initialPassword || initialPassword.length < 16) {
    throw new Error(
      'Defina ADMIN_INITIAL_PASSWORD (mínimo 16 caracteres) no ambiente antes de executar este script.',
    );
  }

  // Break-glass (desenho em camadas, decisão 007): em produção, bootstrap só sem
  // ADMIN existente ou com flag one-shot; confirmação digitada do alvo sempre.
  const existingAdminCount = isProductionTarget()
    ? await prisma.user.count({ where: { role: 'ADMIN' } })
    : 0;
  const breakGlass = assertAdminBootstrapProduction('create_admin_user.ts', {
    confirmationFlag: '--confirm-admin-bootstrap',
    existingAdminCount,
  });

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

    const passwordHash = await bcrypt.hash(initialPassword, 10);

    const user = await prisma.user.upsert({
      where: { email: 'marcelo@birthub360.online' },
      update: {},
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
    if (breakGlass.isProduction) {
      await prisma.auditLog.create({
        data: {
          action: 'ADMIN_BOOTSTRAP_BREAK_GLASS',
          entity: 'User',
          entityId: user.id,
          tenantId: org.id,
          details: JSON.stringify({
            script: 'create_admin_user.ts',
            actor: resolveScriptActor('CREATE_ADMIN_ACTOR'),
            target: breakGlass.targetLabel,
            existingAdminCount,
          }),
        },
      });
      logAuditEvent({
        event: 'ADMIN_BOOTSTRAP_BREAK_GLASS',
        script: 'create_admin_user.ts',
        actor: resolveScriptActor('CREATE_ADMIN_ACTOR'),
        target: breakGlass.targetLabel,
        existingAdminCount,
      });
    }
    console.log('Usuário criado:', user.email);
  } catch (error) {
    console.error('Erro:', error);
  } finally {
    await prisma.$disconnect();
  }
}

void createAdminUser();
