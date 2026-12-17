import 'dotenv/config';
import crypto from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { v4 as uuidv4 } from 'uuid';
import { prisma } from '../src/lib/prisma.js';
import { assertProductionGuard } from './lib/prodGuard.js';

// B-06 (DATA-002/DATA-005): guarda unificada de produção (NODE_ENV + host do banco),
// com opt-in específico ALLOW_PROD_SEED=create-demo. Sem flag de linha de comando solta.
assertProductionGuard('create-demo');

const DEMO_ORG_NAME = '[DEMO-SYNTHETIC] Demo Organization';
const DEMO_EMAIL = 'demo@demo.invalid';

async function main() {
  try {
    // Idempotente: upsert por nome/e-mail — reexecutar não cria org órfã nem duplica usuário.
    const org = await prisma.organization.upsert({
      where: { name: DEMO_ORG_NAME },
      update: {},
      create: { name: DEMO_ORG_NAME },
    });

    const demoPassword =
      process.env.DEMO_USER_PASSWORD || crypto.randomBytes(18).toString('base64url');
    // Mesmo hash do Better Auth (scrypt) usado no login — bcrypt aqui gerava conta que não loga.
    const hashedPassword = await hashPassword(demoPassword);

    const user = await prisma.user.upsert({
      where: { email: DEMO_EMAIL },
      update: {
        name: '[DEMO-SYNTHETIC] Demo User',
        passwordHash: hashedPassword,
        role: 'ADMIN',
        organizationId: org.id,
        emailVerified: true,
      },
      create: {
        id: uuidv4(),
        name: '[DEMO-SYNTHETIC] Demo User',
        email: DEMO_EMAIL,
        passwordHash: hashedPassword,
        role: 'ADMIN',
        organizationId: org.id,
        emailVerified: true,
      },
    });

    const existingAccount = await prisma.account.findFirst({
      where: { userId: user.id, providerId: 'credential' },
    });
    if (existingAccount) {
      await prisma.account.update({
        where: { id: existingAccount.id },
        data: { password: hashedPassword },
      });
    } else {
      await prisma.account.create({
        data: {
          id: uuidv4(),
          userId: user.id,
          accountId: user.id,
          providerId: 'credential',
          password: hashedPassword,
        },
      });
    }

    // Senha nunca impressa: defina DEMO_USER_PASSWORD no ambiente seguro para conhecer a credencial.
    console.log(
      `Usuário demo pronto: ${DEMO_EMAIL} (senha via DEMO_USER_PASSWORD; valor não exibido).`,
    );
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main();
