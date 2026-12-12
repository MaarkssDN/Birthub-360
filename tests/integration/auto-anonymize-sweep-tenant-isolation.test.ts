import { afterAll, describe, expect, it } from 'vitest';
import { runAutoAnonymizeSweep } from '../../src/features/crm/jobs/autoAnonymizeDisqualified.worker';
import { requestContext } from '../../src/lib/async-context';
import { prisma, withRlsContext } from '../../src/lib/prisma';
import { ANONYMIZED_CONTACT_NAME } from '../../src/shared/services/dataSubjectErasure.service';

// DEM-20261211 / B-10 (handoff 13-para-08): `runAutoAnonymizeSweep` lista as organizações sob
// bypass e lê `Lead`/`Contact` dentro do tenant de cada uma, sem bypass. Este teste roda contra o
// Postgres real com RLS: dois tenants sintéticos, A e B, cada um com um lead elegível (Negócios
// Perdidos há > 90 dias) e um lead recente (não elegível). A varredura precisa anonimizar
// exatamente os elegíveis de cada tenant, sem tocar nos demais.
//
// Mesma pegadinha dos outros specs: o callback de `requestContext.run()` precisa ser `async`.
const withBypass = <T>(fn: () => Promise<T>): Promise<T> =>
  requestContext.run({ bypassRls: true }, fn);
const withTenant = <T>(tenantId: string, fn: () => Promise<T>): Promise<T> =>
  requestContext.run({ tenantId }, fn);

const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const ORG_A = `test-auto-anonymize-a-${suffix}`;
const ORG_B = `test-auto-anonymize-b-${suffix}`;

async function seedTenant(orgId: string, tag: string) {
  await withBypass(async () => {
    await prisma.organization.create({ data: { id: orgId, name: `Org ${tag}` } });
  });
  const company = await withTenant(orgId, async () =>
    prisma.company.create({
      data: {
        organizationId: orgId,
        legalName: `Empresa ${tag} LTDA`,
        tradeName: `Empresa ${tag}`,
      },
    }),
  );
  const oldContact = await withTenant(orgId, async () =>
    prisma.contact.create({
      data: {
        organizationId: orgId,
        name: `Titular antigo ${tag}`,
        email: `antigo-${tag}-${suffix}@example.com`,
        companyId: company.id,
      },
    }),
  );
  const recentContact = await withTenant(orgId, async () =>
    prisma.contact.create({
      data: {
        organizationId: orgId,
        name: `Titular recente ${tag}`,
        email: `recente-${tag}-${suffix}@example.com`,
        companyId: company.id,
      },
    }),
  );
  const oldLead = await withTenant(orgId, async () =>
    prisma.lead.create({
      data: {
        organizationId: orgId,
        companyId: company.id,
        contactId: oldContact.id,
        title: `Perdido há muito tempo ${tag}`,
        status: 'Negocios_Perdidos',
      },
    }),
  );
  await withTenant(orgId, async () =>
    prisma.lead.create({
      data: {
        organizationId: orgId,
        companyId: company.id,
        contactId: recentContact.id,
        title: `Perdido ontem ${tag}`,
        status: 'Negocios_Perdidos',
      },
    }),
  );
  // `updatedAt` é @updatedAt: só SQL cru consegue envelhecer o lead (ver
  // auto-anonymize-sweep-idempotency.test.ts para o porquê do withRlsContext).
  await withTenant(orgId, async () => {
    await withRlsContext(
      (tx) =>
        tx.$executeRaw`UPDATE "Lead" SET "updatedAt" = NOW() - INTERVAL '100 days' WHERE id = ${oldLead.id}`,
    );
  });
  return { oldContactId: oldContact.id, recentContactId: recentContact.id };
}

describe('runAutoAnonymizeSweep — dois tenants sob RLS real (Postgres real)', () => {
  afterAll(async () => {
    for (const org of [ORG_A, ORG_B]) {
      await withTenant(org, () => prisma.lead.deleteMany({ where: { organizationId: org } }));
      await withTenant(org, () => prisma.contact.deleteMany({ where: { organizationId: org } }));
      await withTenant(org, () => prisma.company.deleteMany({ where: { organizationId: org } }));
      await withBypass(() => prisma.organization.deleteMany({ where: { id: org } }));
    }
  });

  it('anonimiza só os leads elegíveis de cada tenant, sem tocar nos recentes', async () => {
    const a = await seedTenant(ORG_A, 'A');
    const b = await seedTenant(ORG_B, 'B');

    const result = await runAutoAnonymizeSweep();

    expect(result.anonymizedCount).toBeGreaterThanOrEqual(2);
    expect(result.failedOrganizationIds).not.toContain(ORG_A);
    expect(result.failedOrganizationIds).not.toContain(ORG_B);

    for (const [org, ids] of [
      [ORG_A, a],
      [ORG_B, b],
    ] as const) {
      const oldContact = await withTenant(org, async () =>
        prisma.contact.findUniqueOrThrow({ where: { id: ids.oldContactId } }),
      );
      expect(oldContact.name).toBe(ANONYMIZED_CONTACT_NAME);
      expect(oldContact.email).toBeNull();

      const recentContact = await withTenant(org, async () =>
        prisma.contact.findUniqueOrThrow({ where: { id: ids.recentContactId } }),
      );
      expect(recentContact.name).not.toBe(ANONYMIZED_CONTACT_NAME);
      expect(recentContact.email).not.toBeNull();
    }

    // Isolamento: no escopo de B, nenhum contato de A é visível (e vice-versa).
    const aContactSeenFromB = await withTenant(ORG_B, async () =>
      prisma.contact.findFirst({ where: { id: a.oldContactId } }),
    );
    expect(aContactSeenFromB).toBeNull();
    const bContactSeenFromA = await withTenant(ORG_A, async () =>
      prisma.contact.findFirst({ where: { id: b.oldContactId } }),
    );
    expect(bContactSeenFromA).toBeNull();
  });
});
