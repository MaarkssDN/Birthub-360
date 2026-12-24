import { afterAll, describe, expect, it } from 'vitest';
import { requestContext } from '../../src/lib/async-context';
import { prisma } from '../../src/lib/prisma';
import {
  ANONYMIZED_CONTACT_NAME,
  eraseDataSubject,
} from '../../src/shared/services/dataSubjectErasure.service';
import { exportDataSubjectDossier } from '../../src/shared/services/dataSubjectPortability.service';

// Regressão determinística do ST301 (API Schema Fuzz, run agendado #439): após o
// DELETE /lgpd/titular/:contactId (anonimização que preserva a linha do contato com
// PII zerado), o GET /lgpd/titular/:contactId/export retornava 200 com dossiê
// anonimizado. O contrato espera 404 — recurso removido não é exportável.
//
// Sequência stateful exercitada aqui no nível dos serviços que as rotas chamam
// (lgpdService.eraseContact → eraseDataSubject; lgpdService.exportContact →
// exportDataSubjectDossier, cujo AppError 404 o errorHandler traduz para HTTP 404):
// export antes = sucesso, anonimização = sucesso, export depois = 404,
// cross-tenant = 404 e repetição da anonimização idempotente mantendo o 404.
//
// Mesmo padrão de tests/integration/lgpd-erasure-cross-tenant.test.ts: setup e
// leitura de asserção sob bypass/tenant explícito, serviços sob o RLS real do
// tenant passado. Callbacks de requestContext.run sempre `async` (ver o comentário
// naquele arquivo sobre AsyncLocalStorage + Prisma 7).
const withBypass = <T>(fn: () => Promise<T>): Promise<T> =>
  requestContext.run({ bypassRls: true }, fn);

const withTenant = <T>(tenantId: string, fn: () => Promise<T>): Promise<T> =>
  requestContext.run({ tenantId }, fn);

const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const ORG_A = `test-lgpd-portability-org-a-${suffix}`;
const ORG_B = `test-lgpd-portability-org-b-${suffix}`;

describe('portabilidade LGPD após anonimização do titular (ST301, integração real)', () => {
  afterAll(async () => {
    await withBypass(async () =>
      prisma.organization.deleteMany({ where: { id: { in: [ORG_A, ORG_B] } } }),
    );
  });

  it('exporta antes, retorna 404 depois de anonimizar e mantém idempotência e isolamento', async () => {
    await withBypass(async () => {
      await prisma.organization.create({ data: { id: ORG_A, name: 'Test LGPD Portability A' } });
      await prisma.organization.create({ data: { id: ORG_B, name: 'Test LGPD Portability B' } });
    });

    const companyA = await withTenant(ORG_A, async () =>
      prisma.company.create({ data: { legalName: 'Empresa A LTDA', tradeName: 'Empresa A' } }),
    );
    const companyB = await withTenant(ORG_B, async () =>
      prisma.company.create({ data: { legalName: 'Empresa B LTDA', tradeName: 'Empresa B' } }),
    );

    const contactA = await withTenant(ORG_A, async () =>
      prisma.contact.create({
        data: {
          name: 'Titular A',
          phone: '+5511999990001',
          whatsapp: '+5511999990001',
          email: 'titular-a@example.com',
          companyId: companyA.id,
        },
      }),
    );
    const contactB = await withTenant(ORG_B, async () =>
      prisma.contact.create({
        data: {
          name: 'Titular B',
          phone: '+5511999990002',
          whatsapp: '+5511999990002',
          email: 'titular-b@example.com',
          companyId: companyB.id,
        },
      }),
    );

    // Export antes da anonimização: sucesso com o titular identificado.
    const before = await exportDataSubjectDossier({
      organizationId: ORG_A,
      contactId: contactA.id,
    });
    expect(before.dossier.contact.name).toBe('Titular A');

    // Cross-tenant já nasce 404: o contato de ORG_A não existe para ORG_B.
    await expect(
      exportDataSubjectDossier({ organizationId: ORG_B, contactId: contactA.id }),
    ).rejects.toMatchObject({ statusCode: 404 });

    // Anonimização (o DELETE da rota): sucesso, sem hard delete da linha.
    const erasure = await eraseDataSubject({ organizationId: ORG_A, contactId: contactA.id });
    expect(erasure.alreadyAnonymized).toBe(false);

    const contactAAfter = await withTenant(ORG_A, async () =>
      prisma.contact.findUniqueOrThrow({ where: { id: contactA.id } }),
    );
    expect(contactAAfter.name).toBe(ANONYMIZED_CONTACT_NAME);
    expect(contactAAfter.email).toBeNull();
    expect(contactAAfter.phone).toBeNull();

    // Export depois da anonimização: 404, não dossiê anonimizado.
    await expect(
      exportDataSubjectDossier({ organizationId: ORG_A, contactId: contactA.id }),
    ).rejects.toMatchObject({ statusCode: 404 });

    // Repetição da anonimização é idempotente e o export continua 404.
    const secondErasure = await eraseDataSubject({
      organizationId: ORG_A,
      contactId: contactA.id,
    });
    expect(secondErasure.alreadyAnonymized).toBe(true);
    await expect(
      exportDataSubjectDossier({ organizationId: ORG_A, contactId: contactA.id }),
    ).rejects.toMatchObject({ statusCode: 404 });

    // O titular equivalente de ORG_B segue exportável: nada vazou entre tenants.
    const otherTenant = await exportDataSubjectDossier({
      organizationId: ORG_B,
      contactId: contactB.id,
    });
    expect(otherTenant.dossier.contact.name).toBe('Titular B');
  });
});
