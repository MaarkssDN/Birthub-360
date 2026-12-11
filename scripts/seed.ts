import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';
import { assertProductionGuard } from './lib/prodGuard.js';

const prisma = new PrismaClient();

async function main() {
  assertProductionGuard('seed');
  console.log('Starting baseline seed...');

  const org = await prisma.organization.upsert({
    where: { name: 'Acme Corp Enterprise' },
    update: {},
    create: {
      name: 'Acme Corp Enterprise',
    },
  });

  console.log(`Organization created/found: ${org.id}`);

  // Create an Admin user
  const adminEmail = 'admin@acmecorp.com';
  const existingUser = await prisma.user.findUnique({ where: { email: adminEmail } });

  if (!existingUser) {
    await prisma.user.create({
      data: {
        name: '[DEMO-SYNTHETIC] System Admin',
        email: adminEmail,
        // Senha aleatória, nunca impressa nem persistida em claro: a conta só é utilizável após reset de senha.
        passwordHash: await bcrypt.hash(randomBytes(32).toString('hex'), 10),
        role: 'ADMIN',
        organizationId: org.id,
      },
    });
    console.log('Admin user created');
  }

  console.log('Seed completed successfully.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
