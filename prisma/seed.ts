import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { requestContext } from '../src/lib/async-context.js';
import { assertSeedNotProduction } from '../scripts/lib/prodGuard.js';
import { demoEmail, demoLabel } from '../scripts/lib/demoMarker.js';

/**
 * Trava obrigatória B-06 (Agente 14 — Bia): delega à guarda canônica única
 * (scripts/lib/prodGuard.ts), política absoluta sem bypass para seed/demo.
 * Mantida como wrapper para preservar a API usada pelo seed e pelos testes.
 */
export function assertSeedEnvironmentSafe(
  envVars: Record<string, string | undefined> = process.env,
): void {
  assertSeedNotProduction('prisma-seed', envVars);
}

/**
 * Seed Canônico de Banco de Dados — Agente 14 (Bia)
 *
 * Princípios de Isolamento e Segurança (B-06):
 * - Bloqueia execução em produção (NODE_ENV=production ou host gerenciado/produtivo).
 * - Usa geradores UUID v4 randômicos para organização e IDs de entidades (zero ID estático que colida em ambientes reais).
 * - Marca TODO campo visível em tela (organização, usuário, tradeName,
 *   contato, título) com [DEMO-SYNTHETIC] via demoLabel — marcar só o
 *   legalName deixava o tradeName, que é o que as listas mostram, limpo.
 * - E-mails em @exemplo.invalid (domínio reservado, nunca entregável).
 * - Garante isolamento estrito de tenantId e contexto RLS em todas as relações inseridas.
 */
export async function runIsolatedSeed(db: PrismaClient) {
  assertSeedEnvironmentSafe();

  const seedRunId = randomUUID().slice(0, 8);
  const organizationId = randomUUID();
  const orgName = demoLabel(`Demo Organization ${seedRunId}`);

  const org = await requestContext.run({ bypassRls: true }, () =>
    db.organization.create({
      data: {
        id: organizationId,
        name: orgName,
      },
    }),
  );

  return requestContext.run({ tenantId: org.id }, async () => {
    const adminUserId = randomUUID();
    const adminEmail = demoEmail(`admin-demo-${seedRunId}`);

    const adminUser = await db.user.create({
      data: {
        id: adminUserId,
        name: demoLabel(`Admin Demo ${seedRunId}`),
        email: adminEmail,
        role: 'ADMIN',
        organizationId: org.id,
        passwordHash: '$2b$10$wE1.DummyHashForSeedOnlyIsolatedEnvironment0000000',
      },
    });

    const companyId = randomUUID();
    const company = await db.company.create({
      data: {
        id: companyId,
        organizationId: org.id,
        legalName: demoLabel(`Clínica Santa Helena ${seedRunId} Ltda`),
        tradeName: demoLabel(`Clínica Santa Helena ${seedRunId}`),
        status: 'Ativo',
      },
    });

    const contactId = randomUUID();
    const contact = await db.contact.create({
      data: {
        id: contactId,
        organizationId: org.id,
        companyId: company.id,
        name: demoLabel(`Dr. Roberto Demo ${seedRunId}`),
        role: 'Diretor Clínico',
        email: demoEmail(`contato-demo-${seedRunId}`),
        phone: '+5500000000000' // sintético, padrão não discável (B-06),
      },
    });

    const leadId = randomUUID();
    const lead = await db.lead.create({
      data: {
        id: leadId,
        organizationId: org.id,
        companyId: company.id,
        contactId: contact.id,
        title: demoLabel(`Oportunidade Expansão Maternidade ${seedRunId}`),
        status: 'Nova_Oportunidade',
        amount: 45000,
        probability: 60,
      },
    });

    return {
      organization: org,
      adminUser,
      company,
      contact,
      lead,
    };
  });
}

if (process.argv[1] && process.argv[1].endsWith('seed.ts')) {
  try {
    assertSeedEnvironmentSafe();
  } catch (err) {
    console.error('❌ Erro durante execução do seed:', err);
    process.exit(1);
  }
  import('../src/lib/prisma.js')
    .then(async ({ prisma }) => {
      const res = await runIsolatedSeed(prisma as unknown as PrismaClient);
      console.log(`✅ Seed isolado concluído com sucesso para org: ${res.organization.id}`);
      await prisma.$disconnect();
      process.exit(0);
    })
    .catch((err) => {
      console.error('❌ Erro durante execução do seed:', err);
      process.exit(1);
    });
}
