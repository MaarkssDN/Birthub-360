import { describe, it, expect, beforeEach } from 'vitest';
import { prisma, runInTransaction } from '../../src/lib/prisma';
import { requestContext } from '../../src/lib/async-context';
import { contactService } from '../../src/features/contacts/services/contact.service';
import { CompanyFactory, ContactFactory } from '../helpers/factories';

const ORG_A = 'test-org-id';
const ORG_B = 'test-org-b-1346';

async function seedCompany(organizationId: string) {
  return requestContext.run({ tenantId: organizationId }, () =>
    prisma.company.create({ data: CompanyFactory.build({ organizationId }) }),
  );
}

function contactData(companyId: string) {
  const data = ContactFactory.build({ companyId, organizationId: ORG_A });
  delete (data as any).company;
  delete (data as any).organizationId;
  return data as never;
}

describe('ContactService Integration', () => {
  beforeEach(async () => {
    await prisma.contact.deleteMany();
    await prisma.company.deleteMany();
    const exists = await requestContext.run({ bypassRls: true }, () =>
      prisma.organization.findUnique({ where: { id: ORG_B } }),
    );
    if (!exists) {
      await requestContext.run({ bypassRls: true }, () =>
        prisma.organization.create({ data: { id: ORG_B, name: 'Test Org B 1346' } }),
      );
    }
  });

  describe('create', () => {
    it('should create a new contact with a company successfully', async () => {
      const company = await prisma.company.create({
        data: CompanyFactory.build({ organizationId: ORG_A }),
      });
      const result = await contactService.create(ORG_A, contactData(company.id));
      expect(result.companyId).toBe(company.id);
    });
  });

  // Samuel 114 item 6 / Noemi 116 plano Postgres: negativos cross-tenant em DB real.
  // FK composta (Noemi P1) é migration separada, fora deste veículo.
  describe('cross-tenant / soft-delete (DB real)', () => {
    it('1. create com company de outro tenant -> 404 e nenhuma linha', async () => {
      const companyB = await seedCompany(ORG_B);
      await expect(contactService.create(ORG_A, contactData(companyB.id))).rejects.toMatchObject({
        statusCode: 404,
      });
      expect(await prisma.contact.count()).toBe(0);
    });

    it('2. create com company soft-deletada do próprio tenant -> 404, nenhuma linha', async () => {
      const company = await seedCompany(ORG_A);
      await prisma.company.delete({ where: { id: company.id } });
      await expect(contactService.create(ORG_A, contactData(company.id))).rejects.toMatchObject({
        statusCode: 404,
      });
      expect(await prisma.contact.count()).toBe(0);
    });

    it('3. update trocando para company de outro tenant -> 404, contato inalterado', async () => {
      const companyA = await seedCompany(ORG_A);
      const companyB = await seedCompany(ORG_B);
      const contact = await contactService.create(ORG_A, contactData(companyA.id));
      await expect(
        contactService.update(ORG_A, contact.id, { companyId: companyB.id }),
      ).rejects.toMatchObject({ statusCode: 404 });
      const after = await contactService.findById(ORG_A, contact.id);
      expect(after?.companyId).toBe(companyA.id);
    });

    it('4. update trocando para company soft-deletada -> 404, contato inalterado', async () => {
      const companyA = await seedCompany(ORG_A);
      const deleted = await seedCompany(ORG_A);
      await prisma.company.delete({ where: { id: deleted.id } });
      const contact = await contactService.create(ORG_A, contactData(companyA.id));
      await expect(
        contactService.update(ORG_A, contact.id, { companyId: deleted.id }),
      ).rejects.toMatchObject({ statusCode: 404 });
      const after = await contactService.findById(ORG_A, contact.id);
      expect(after?.companyId).toBe(companyA.id);
    });

    it('5. findAll/findById não expõem contato soft-deletado', async () => {
      const companyA = await seedCompany(ORG_A);
      const contact = await contactService.create(ORG_A, contactData(companyA.id));
      await contactService.delete(ORG_A, contact.id);
      expect(await contactService.findById(ORG_A, contact.id)).toBeNull();
      const list = await contactService.findAll(ORG_A);
      expect(list.data.map((c) => c.id)).not.toContain(contact.id);
      expect(list.meta.total).toBe(0);
    });

    it('6. delete/enrich/update sobre contato soft-deletado -> 404', async () => {
      const companyA = await seedCompany(ORG_A);
      const contact = await contactService.create(ORG_A, contactData(companyA.id));
      await contactService.delete(ORG_A, contact.id);
      await expect(contactService.delete(ORG_A, contact.id)).rejects.toMatchObject({
        statusCode: 404,
      });
      await expect(contactService.enrich(ORG_A, contact.id)).rejects.toMatchObject({
        statusCode: 404,
      });
      await expect(
        contactService.update(ORG_A, contact.id, { name: 'Ressuscita' }),
      ).rejects.toMatchObject({ statusCode: 404 });
    });

    it('7. payload com organizationId/id/deletedAt injetados é ignorado no update', async () => {
      const companyA = await seedCompany(ORG_A);
      const contact = await contactService.create(ORG_A, contactData(companyA.id));
      const updated = await contactService.update(ORG_A, contact.id, {
        name: 'Nome Novo',
        organizationId: ORG_B,
        id: 'id-injetado',
        deletedAt: new Date(),
      } as never);
      expect(updated.id).toBe(contact.id);
      expect(updated.organizationId).toBe(ORG_A);
      expect(updated.deletedAt).toBeNull();
    });

    it('8. rollback: falha após a escrita no fluxo transacional não persiste parcial', async () => {
      const companyA = await seedCompany(ORG_A);
      await expect(
        runInTransaction(
          async () => {
            await contactService.create(ORG_A, contactData(companyA.id));
            throw new Error('falha forçada pós-escrita');
          },
          { organizationId: ORG_A },
        ),
      ).rejects.toThrow('falha forçada');
      expect(await prisma.contact.count()).toBe(0);
    });
  });
});
