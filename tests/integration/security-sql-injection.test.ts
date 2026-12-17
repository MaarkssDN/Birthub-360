/**
 * Testes adversariais de segurança - SQL Injection
 * TD-012/DT-013
 *
 * Verifica que inputs maliciosos não causam SQL injection.
 * O Prisma usa prepared statements por padrão, mas validamos que não há
 * construção manual de queries vulneráveis.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '../../src/lib/prisma';
import { requestContext } from '../../src/lib/async-context';
import { signUpRealUser, withRlsBypass, type RealSessionUser } from '../helpers/rbac-e2e-helpers';

const asOrg = <T>(tenantId: string, fn: () => Promise<T>): Promise<T> =>
  requestContext.run({ tenantId }, fn);

describe('Security - SQL Injection Prevention', () => {
  let user: RealSessionUser;
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdLeadIds: string[] = [];

  beforeAll(async () => {
    const rnd = Math.random().toString(36).substring(2, 7);
    user = await signUpRealUser(`user-sqli-${rnd}`, 'VISUALIZADOR');
    createdUserIds.push(user.userId);
    createdOrgIds.push(user.organizationId);
  }, 30_000);

  afterAll(async () => {
    for (const orgId of createdOrgIds) {
      await asOrg(orgId, async () => {
        await prisma.lead.deleteMany({ where: { organizationId: orgId } });
        await prisma.contact.deleteMany({ where: { organizationId: orgId } });
        await prisma.company.deleteMany({ where: { organizationId: orgId } });
      });
    }
    await withRlsBypass(async () => {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    });
  });

  describe('SQL Injection em inputs de texto', () => {
    it('deve sanitizar aspas simples em título de lead', async () => {
      await asOrg(user.organizationId, async () => {
        const company = await prisma.company.create({
          data: {
            legalName: 'Test Company Ltda',
            tradeName: 'Test Company',
            organizationId: user.organizationId,
          },
        });

        const maliciousName = "Lead'; DROP TABLE leads; --";
        const lead = await prisma.lead.create({
          data: {
            title: maliciousName,
            companyId: company.id,
            organizationId: user.organizationId,
            status: 'Lead_Recebido',
          },
        });

        createdLeadIds.push(lead.id);

        // O lead deve ser criado com o título literal (Prisma sanitiza)
        expect(lead.title).toBe(maliciousName);

        // A tabela leads ainda deve existir (não foi dropada)
        const leadCount = await prisma.lead.count();
        expect(leadCount).toBeGreaterThan(0);
      });
    });

    it('deve sanitizar comentários SQL em email de contato', async () => {
      await asOrg(user.organizationId, async () => {
        const company = await prisma.company.create({
          data: {
            legalName: 'Test Company 2 Ltda',
            tradeName: 'Test Company 2',
            organizationId: user.organizationId,
          },
        });

        const maliciousEmail = "test@example.com'; --";
        const contact = await prisma.contact.create({
          data: {
            name: 'Test Contact',
            email: maliciousEmail,
            companyId: company.id,
            organizationId: user.organizationId,
          },
        });

        // O email deve ser salvo e recuperado literalmente
        expect(contact.email).toBe(maliciousEmail);
      });
    });

    it('deve sanitizar UNION SELECT em título de lead', async () => {
      await asOrg(user.organizationId, async () => {
        const company = await prisma.company.create({
          data: {
            legalName: 'Test Company 3 Ltda',
            tradeName: 'Test Company 3',
            organizationId: user.organizationId,
          },
        });

        const maliciousName = "Lead' UNION SELECT * FROM users--";
        const lead = await prisma.lead.create({
          data: {
            title: maliciousName,
            companyId: company.id,
            organizationId: user.organizationId,
            status: 'Lead_Recebido',
          },
        });

        createdLeadIds.push(lead.id);

        // O título deve ser salvo literalmente
        expect(lead.title).toBe(maliciousName);

        // Não deve retornar dados de users
        const retrievedLead = await prisma.lead.findUnique({
          where: { id: lead.id },
        });
        expect(retrievedLead?.title).toBe(maliciousName);
      });
    });
  });

  describe('Verificação de prepared statements', () => {
    it('uso de $queryRawUnsafe/$executeRawUnsafe restrito aos arquivos aprovados', async () => {
      // Guard estático (achado P2 AUDIT-TESTES-20261215): o Prisma usa prepared
      // statements por padrão, mas as variantes Unsafe executam a string como
      // recebida — valores só são seguros se passados como parâmetros. Este
      // teste congela o conjunto de arquivos de src/ que chamam as variantes
      // Unsafe; um arquivo novo usando Unsafe reprova aqui e exige revisão de
      // segurança + atualização consciente desta lista (nunca só para ficar verde).
      const { readdir, readFile } = await import('node:fs/promises');
      const path = await import('node:path');
      const srcDir = path.resolve(process.cwd(), 'src');
      const entries = await readdir(srcDir, { recursive: true });
      const callPattern = /\$(queryRawUnsafe|executeRawUnsafe)\s*[<(]/;
      const offenders: string[] = [];
      for (const entry of entries) {
        if (!/\.(ts|tsx)$/.test(entry)) continue;
        const content = await readFile(path.join(srcDir, entry), 'utf8');
        if (callPattern.test(content)) {
          offenders.push(`src/${entry.split(path.sep).join('/')}`);
        }
      }
      expect(offenders.sort()).toEqual([
        'src/bootstrap/dbRoleCheck.ts',
        'src/features/prospecting/outbound/server/db.ts',
        'src/lib/prisma.ts',
        'src/lib/queue/outbox/prismaOutbox.repository.ts',
      ]);
    });
  });
});
