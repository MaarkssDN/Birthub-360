import 'dotenv/config';
import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { v4 as uuidv4 } from 'uuid';
import { prisma } from '../src/lib/prisma.js';
import { assertScriptNotProduction } from './lib/production-guard.js';

// Classificação B-06 (Bia 14): CAMADA 1 — bloqueio absoluto em produção, sem
// bypass. Cria organização/usuário demo com papel administrativo; demo nunca
// entra em produção. A antiga flag --allow-demo-creation foi removida (R1 do
// G4 das seeds: override não pode virar caminho permanente).
assertScriptNotProduction('scripts/create-demo.ts');

async function main() {
  try {
    console.log('Creating Organization...');
    const org = await prisma.organization.create({
      data: { name: 'Demo Organization ' + Date.now() },
    });

    const demoPassword = process.env.DEMO_USER_PASSWORD || `demo-${crypto.randomBytes(6).toString('hex')}!`;
    console.log('Hashing password...');
    const hashedPassword = await bcrypt.hash(demoPassword, 10);

    console.log('Creating User...');
    const userId = uuidv4();

    const user = await prisma.user.create({
      data: {
        id: userId,
        name: 'Demo User',
        email: 'demo@demo.com',
        passwordHash: hashedPassword,
        role: 'ADMINISTRADOR',
        organizationId: org.id,
        emailVerified: true,
      },
    });

    console.log('Creating Account...');
    await prisma.account.create({
      data: {
        id: uuidv4(),
        userId: user.id,
        accountId: user.email,
        providerId: 'credential',
        password: hashedPassword,
      },
    });

    console.log(`User successfully created: demo@demo.com / ${demoPassword}`);
  } catch (e) {
    console.error(e);
  } finally {
    await prisma.$disconnect();
  }
}

main();
