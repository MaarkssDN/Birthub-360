import { randomBytes } from 'node:crypto';
import { auth } from '../src/lib/auth.js';
import { assertProductionGuard } from './lib/prodGuard.js';
import { prisma } from '../src/lib/prisma.js';

async function main() {
  assertProductionGuard('create-temp-audit-user');
  try {
    const timestamp = Date.now();
    const email = `audit-${timestamp}@birthhub360.internal`;
    // Senha aleatória forte por execução; nunca hardcoded nem impressa (B-06).
    const password = process.env.AUDIT_TEMP_PASSWORD ?? randomBytes(18).toString('base64url');
    const orgName = `[DEMO-SYNTHETIC] Audit Org ${timestamp}`;

    const res = await auth.api.signUpEmail({
      body: {
        email,
        password,
        name: 'Audit Temp User',
        organizationName: orgName,
      },
    });

    console.log('User created:', JSON.stringify({ email, organizationName: orgName }, null, 2));
    console.log('Senha definida via AUDIT_TEMP_PASSWORD ou gerada aleatoriamente (não impressa).');
  } catch (err) {
    console.error('Error creating user:', err);
  } finally {
    await prisma.$disconnect();
  }
}

main();
