import { describe, expect, it, vi } from 'vitest';
import {
  assertCompanyInTenant,
  assertContactInTenant,
  assertLeadInTenant,
  type TenantFkGuardClient,
} from '../tenantFkGuard.js';

/**
 * FIX-TENANT-FK-GUARD-20261215 — acesso cruzado: as FKs simples
 * (Contact.companyId, Lead.companyId/contactId, Activity.leadId) não têm
 * amarra de tenant no banco; a guarda precisa rejeitar id de outra
 * organização (findFirst escopado retorna null) e aceitar o do próprio
 * tenant, sempre filtrando por organizationId + deletedAt: null.
 */
function mockClient(found: boolean) {
  const findFirst = vi.fn().mockResolvedValue(found ? { id: 'x-1' } : null);
  const client = {
    company: { findFirst },
    contact: { findFirst },
    lead: { findFirst },
  } as unknown as TenantFkGuardClient;
  return { client, findFirst };
}

describe('tenantFkGuard — acesso cruzado entre tenants', () => {
  it.each([
    ['empresa', assertCompanyInTenant],
    ['contato', assertContactInTenant],
    ['lead', assertLeadInTenant],
  ] as const)(
    '%s do próprio tenant passa, com filtro organizationId + deletedAt',
    async (_n, fn) => {
      const { client, findFirst } = mockClient(true);
      await expect(fn('org-a', 'x-1', client)).resolves.toBeUndefined();
      expect(findFirst).toHaveBeenCalledWith({
        where: { id: 'x-1', organizationId: 'org-a', deletedAt: null },
        select: { id: true },
      });
    },
  );

  it.each([
    ['empresa', assertCompanyInTenant, /Empresa vinculada/],
    ['contato', assertContactInTenant, /Contato vinculado/],
    ['lead', assertLeadInTenant, /Lead vinculado/],
  ] as const)('%s de outro tenant (ou soft-deletado) é rejeitado com 400', async (_n, fn, msg) => {
    const { client } = mockClient(false);
    await expect(fn('org-a', 'x-de-outro-tenant', client)).rejects.toMatchObject({
      message: expect.stringMatching(msg),
      statusCode: 400,
    });
  });
});
