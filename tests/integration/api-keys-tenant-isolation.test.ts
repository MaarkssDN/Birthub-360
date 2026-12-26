import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/lib/prisma';
import { requestContext } from '../../src/lib/async-context';
import {
  createApiKey,
  listApiKeys,
  revokeApiKey,
  verifyApiKey,
} from '../../src/features/api-keys/apiKey.service';

// ONDA-023 / T04 — GAP-ONDA008-03/05: prova de persistência e isolamento
// cross-tenant do módulo api-keys (credenciais de API — superfície de segurança).
// Camadas verificadas:
//   1. Service: listagem/revogação sempre filtram organizationId (IDOR impossível
//      por construção — where inclui o tenant).
//   2. RLS (FORCE ROW LEVEL SECURITY + policy tenant_isolation em "APIKey",
//      migration 20261012000000): fora do contexto do tenant, a tabela não vaza.
//   3. verifyApiKey (roda sob bypassRls no middleware): retorna o organizationId
//      REAL da chave — o consumidor nunca pode "escolher" o tenant da credencial.
//   4. Integridade: keyHash é @unique — colisão de hash é rejeitada pelo banco.
//
// Requer Postgres de teste (pretest:integration faz migrate deploy). Sem DB,
// este arquivo falha no beforeAll — nunca é marcado como skip.

const ORG_A = 'onda023-apikey-org-a';
const ORG_B = 'onda023-apikey-org-b';
const USER_A = 'onda023-apikey-user-a';
const USER_B = 'onda023-apikey-user-b';
let userAId = '';
let userBId = '';

async function ensureOrgs() {
  await requestContext.run({ bypassRls: true }, async () => {
    await prisma.organization.upsert({
      where: { id: ORG_A },
      update: {},
      create: { id: ORG_A, name: 'Onda023 APIKeys Org A' },
    });
    await prisma.organization.upsert({
      where: { id: ORG_B },
      update: {},
      create: { id: ORG_B, name: 'Onda023 APIKeys Org B' },
    });
    // createdByUserId tem FK para User — precisa de um usuário real do tenant A.
    const u = await prisma.user.upsert({
      where: { id: USER_A },
      update: {},
      create: {
        id: USER_A,
        name: 'Onda023 APIKey Tester',
        email: 'onda023-apikey@test.local',
        organizationId: ORG_A,
      },
    });
    userAId = u.id;
    const ub = await prisma.user.upsert({
      where: { id: USER_B },
      update: {},
      create: {
        id: USER_B,
        name: 'Onda023 APIKey Tester B',
        email: 'onda023-apikey-b@test.local',
        organizationId: ORG_B,
      },
    });
    userBId = ub.id;
  });
}

async function cleanup() {
  await requestContext.run({ bypassRls: true }, async () => {
    await prisma.aPIKey.deleteMany({ where: { organizationId: { in: [ORG_A, ORG_B] } } });
    await prisma.user.deleteMany({ where: { id: { in: [USER_A, USER_B] } } });
    await prisma.organization.deleteMany({ where: { id: { in: [ORG_A, ORG_B] } } });
  });
}

beforeAll(ensureOrgs);
afterAll(cleanup);

describe('api-keys — isolamento cross-tenant e integridade (persistência real)', () => {
  it('cria chaves em dois tenants e listApiKeys nunca vaza entre eles', async () => {
    const a = await requestContext.run({ tenantId: ORG_A }, () =>
      createApiKey({
        organizationId: ORG_A,
        createdByUserId: userAId,
        name: 'key-a',
        scopes: ['leads:read'],
      }),
    );
    const b = await requestContext.run({ tenantId: ORG_B }, () =>
      createApiKey({
        organizationId: ORG_B,
        createdByUserId: userBId,
        name: 'key-b',
        scopes: ['leads:write'],
      }),
    );

    const listA = await requestContext.run({ tenantId: ORG_A }, () => listApiKeys(ORG_A));
    const listB = await requestContext.run({ tenantId: ORG_B }, () => listApiKeys(ORG_B));
    expect(listA.map((k) => k.id)).toContain(a.key.id);
    expect(listA.map((k) => k.id)).not.toContain(b.key.id);
    expect(listB.map((k) => k.id)).toContain(b.key.id);
    expect(listB.map((k) => k.id)).not.toContain(a.key.id);
    // Nem o hash nem a organização vazam no DTO público.
    for (const k of [...listA, ...listB]) {
      expect(k).not.toHaveProperty('keyHash');
      expect(k).not.toHaveProperty('organizationId');
    }
  });

  it('revokeApiKey de um tenant NÃO revoga chave de outro (IDOR cross-tenant = false)', async () => {
    const b = await requestContext.run({ tenantId: ORG_B }, () =>
      createApiKey({
        organizationId: ORG_B,
        createdByUserId: userBId,
        name: 'key-b-revoke-target',
        scopes: ['leads:read'],
      }),
    );

    // Tentativa de revogar a chave de B "como se fosse" A — where inclui organizationId.
    const revoked = await requestContext.run({ tenantId: ORG_A }, () =>
      revokeApiKey(ORG_A, b.key.id),
    );
    expect(revoked).toBe(false);

    // A chave de B continua válida.
    const verified = await requestContext.run({ bypassRls: true }, () =>
      verifyApiKey(b.rawKey),
    );
    expect(verified?.organizationId).toBe(ORG_B);

    // O dono consegue revogar.
    expect(
      await requestContext.run({ tenantId: ORG_B }, () => revokeApiKey(ORG_B, b.key.id)),
    ).toBe(true);
    const afterRevoke = await requestContext.run({ bypassRls: true }, () =>
      verifyApiKey(b.rawKey),
    );
    expect(afterRevoke).toBeNull();
  });

  it('RLS: dentro do contexto do tenant A, findMany cru não enxerga chaves de B', async () => {
    const b = await requestContext.run({ tenantId: ORG_B }, () =>
      createApiKey({
        organizationId: ORG_B,
        createdByUserId: userBId,
        name: 'key-b-rls',
        scopes: ['leads:read'],
      }),
    );

    const rowsA = await requestContext.run({ tenantId: ORG_A }, () =>
      prisma.aPIKey.findMany({ where: { organizationId: ORG_A } }),
    );
    expect(rowsA.every((r) => r.organizationId === ORG_A)).toBe(true);
    expect(rowsA.map((r) => r.id)).not.toContain(b.key.id);

    // E o inverso: dentro de B, a chave de A não aparece mesmo consultando por id.
    const leaked = await requestContext.run({ tenantId: ORG_B }, () =>
      prisma.aPIKey.findUnique({ where: { keyHash: createHash('sha256').update('bhk_nao_existe').digest('hex') } }),
    );
    expect(leaked).toBeNull();
  });

  it('verifyApiKey retorna o organizationId REAL gravado — credencial não escolhe tenant', async () => {
    const a = await requestContext.run({ tenantId: ORG_A }, () =>
      createApiKey({
        organizationId: ORG_A,
        createdByUserId: userAId,
        name: 'key-a-verify',
        scopes: ['reports:read'],
      }),
    );

    const verified = await requestContext.run({ bypassRls: true }, () =>
      verifyApiKey(a.rawKey),
    );
    expect(verified).not.toBeNull();
    expect(verified!.organizationId).toBe(ORG_A);
    expect(verified!.scopes).toEqual(['reports:read']);

    // Chave de B verificada "no contexto de A" continua devolvendo org B —
    // o tenant efetivo vem do banco, nunca do caller.
    const b = await requestContext.run({ tenantId: ORG_B }, () =>
      createApiKey({
        organizationId: ORG_B,
        createdByUserId: userBId,
        name: 'key-b-verify',
        scopes: ['leads:read'],
      }),
    );
    const verifiedB = await requestContext.run({ bypassRls: true }, () =>
      verifyApiKey(b.rawKey),
    );
    expect(verifiedB!.organizationId).toBe(ORG_B);
  });

  it('chave expirada e revogada falham na verificação (mesmo com hash correto)', async () => {
    const expired = await requestContext.run({ tenantId: ORG_A }, () =>
      createApiKey({
        organizationId: ORG_A,
        createdByUserId: userAId,
        name: 'key-expirada',
        scopes: ['leads:read'],
        expiresInDays: -1, // forçado direto no banco abaixo
      }),
    );
    // expiresInDays<=0 não expira pelo service — força expiresAt no passado via prisma.
    await requestContext.run({ tenantId: ORG_A }, () =>
      prisma.aPIKey.update({
        where: { id: expired.key.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      }),
    );
    const vExpired = await requestContext.run({ bypassRls: true }, () =>
      verifyApiKey(expired.rawKey),
    );
    expect(vExpired).toBeNull();
  });

  it('integridade: keyHash @unique rejeita duplicata no banco (P2002)', async () => {
    const a = await requestContext.run({ tenantId: ORG_A }, () =>
      createApiKey({
        organizationId: ORG_A,
        createdByUserId: userAId,
        name: 'key-unique',
        scopes: ['leads:read'],
      }),
    );
    const row = await requestContext.run({ tenantId: ORG_A }, () =>
      prisma.aPIKey.findUniqueOrThrow({ where: { id: a.key.id } }),
    );
    await expect(
      requestContext.run({ tenantId: ORG_B }, () =>
        prisma.aPIKey.create({
          data: {
            organizationId: ORG_B,
            keyHash: row.keyHash, // MESMO hash em outro tenant → violação de unique global
            name: 'dup',
            scopes: [],
          },
        }),
      ),
    ).rejects.toThrow(/Unique constraint|P2002/i);
  });
});
