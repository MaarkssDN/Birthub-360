import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import {
  apiKeyMatchesScope,
  createApiKey,
  listApiKeys,
  revokeApiKey,
  verifyApiKey,
} from '@/features/api-keys/apiKey.service';

// ONDA-023 / GAP-ONDA008-03 — o módulo que emite e verifica credenciais de API
// (src/features/api-keys/**) tinha 10.8% de cobertura unitária e zero testes.
// Estes testes cobrem os comportamentos críticos de credencial: hash-only no
// banco, anti-enumeração na verificação, escopo de tenant na revogação e
// matching de escopo — sempre com prisma mockado (camada unitária).

vi.mock('@/lib/prisma', () => ({
  prisma: {
    aPIKey: {
      create: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}));

const ORG_A = 'org-a';
const ORG_B = 'org-b';

function dbRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'key-1',
    organizationId: ORG_A,
    keyHash: 'hash',
    name: 'ci-key',
    scopes: ['crm:read'],
    createdByUserId: 'user-1',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    expiresAt: null,
    lastUsedAt: null,
    revokedAt: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.aPIKey.update).mockResolvedValue({} as never);
});

describe('createApiKey', () => {
  it('gera chave bruta bhk_ de 32 bytes e persiste SOMENTE o hash SHA-256', async () => {
    vi.mocked(prisma.aPIKey.create).mockImplementation(async ({ data }) =>
      dbRow({
        organizationId: data.organizationId,
        name: data.name,
        scopes: data.scopes,
        expiresAt: data.expiresAt,
      }),
    );

    const { key, rawKey } = await createApiKey({
      organizationId: ORG_A,
      createdByUserId: 'user-1',
      name: 'ci',
      scopes: ['crm:read'],
    });

    expect(rawKey).toMatch(/^bhk_[A-Za-z0-9_-]{43}$/);
    const createArg = vi.mocked(prisma.aPIKey.create).mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    // O banco NUNCA recebe a chave bruta — só o digest.
    expect(createArg.data.keyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(createArg.data.keyHash).not.toBe(rawKey);
    expect(JSON.stringify(createArg.data)).not.toContain(rawKey);
    expect(key.id).toBe('key-1');
    expect(key.scopes).toEqual(['crm:read']);
  });

  it('expiresInDays ausente/<=0 resulta em expiresAt null (chave sem expiração)', async () => {
    vi.mocked(prisma.aPIKey.create).mockImplementation(async ({ data }) =>
      dbRow({ expiresAt: data.expiresAt }),
    );

    await createApiKey({
      organizationId: ORG_A,
      createdByUserId: 'u',
      name: 'k',
      scopes: ['crm:read'],
      expiresInDays: null,
    });
    await createApiKey({
      organizationId: ORG_A,
      createdByUserId: 'u',
      name: 'k2',
      scopes: ['crm:read'],
      expiresInDays: 0,
    });
    await createApiKey({
      organizationId: ORG_A,
      createdByUserId: 'u',
      name: 'k3',
      scopes: ['crm:read'],
      expiresInDays: 30,
    });

    const calls = vi.mocked(prisma.aPIKey.create).mock.calls;
    expect((calls[0][0] as { data: { expiresAt: unknown } }).data.expiresAt).toBeNull();
    expect((calls[1][0] as { data: { expiresAt: unknown } }).data.expiresAt).toBeNull();
    const exp30 = (calls[2][0] as { data: { expiresAt: Date } }).data.expiresAt;
    expect(exp30.getTime()).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1000);
    expect(exp30.getTime()).toBeLessThanOrEqual(Date.now() + 31 * 24 * 60 * 60 * 1000);
  });
});

describe('createApiKey — escopo obrigatório (FIX-AUTH-3-20261215)', () => {
  it('rejeita scopes vazio/só espaços sem gravar no banco', async () => {
    await expect(
      createApiKey({ organizationId: ORG_A, createdByUserId: 'u', name: 'k', scopes: [] }),
    ).rejects.toThrow(/ao menos um escopo/);
    await expect(
      createApiKey({ organizationId: ORG_A, createdByUserId: 'u', name: 'k', scopes: ['  '] }),
    ).rejects.toThrow(/ao menos um escopo/);
    expect(vi.mocked(prisma.aPIKey.create)).not.toHaveBeenCalled();
  });
});

describe('listApiKeys', () => {
  it('filtra estritamente por organizationId e nunca retorna keyHash', async () => {
    vi.mocked(prisma.aPIKey.findMany).mockResolvedValue([dbRow(), dbRow({ id: 'key-2' })]);
    const keys = await listApiKeys(ORG_A);

    expect(vi.mocked(prisma.aPIKey.findMany).mock.calls[0][0]).toMatchObject({
      where: { organizationId: ORG_A },
      orderBy: { createdAt: 'desc' },
    });
    expect(keys).toHaveLength(2);
    expect(keys[0]).not.toHaveProperty('keyHash');
    expect(keys[0]).not.toHaveProperty('organizationId');
  });

  it('scopes persistidos em formato inesperado viram lista vazia (fail-safe)', async () => {
    vi.mocked(prisma.aPIKey.findMany).mockResolvedValue([
      dbRow({ scopes: 'crm:read' as unknown as string[] }),
      dbRow({ id: 'k2', scopes: [1, 'ok', null] as unknown as string[] }),
    ]);
    const keys = await listApiKeys(ORG_A);
    expect(keys[0].scopes).toEqual([]);
    expect(keys[1].scopes).toEqual(['ok']);
  });
});

describe('revokeApiKey — isolamento de tenant', () => {
  it('só revoga quando id E organizationId coincidem e revokedAt é null', async () => {
    vi.mocked(prisma.aPIKey.updateMany).mockResolvedValue({ count: 1 } as never);
    const ok = await revokeApiKey(ORG_A, 'key-1');
    expect(ok).toBe(true);
    expect(vi.mocked(prisma.aPIKey.updateMany).mock.calls[0][0]).toMatchObject({
      where: { id: 'key-1', organizationId: ORG_A, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('chave de outro tenant (ou já revogada) retorna false — cross-tenant negado', async () => {
    // O banco retorna count=0 porque o where inclui organizationId — IDOR impossível
    // por construção: revogar key-1 "de ORG_B" com organizationId=ORG_A não casa.
    vi.mocked(prisma.aPIKey.updateMany).mockResolvedValue({ count: 0 } as never);
    const ok = await revokeApiKey(ORG_A, 'key-do-tenant-b');
    expect(ok).toBe(false);
  });
});

describe('verifyApiKey — anti-enumeração', () => {
  it('rejeita sem consultar o banco quando o prefixo não é bhk_', async () => {
    expect(await verifyApiKey('sk_live_abc')).toBeNull();
    expect(await verifyApiKey('')).toBeNull();
    expect(await verifyApiKey('bhk_')).toBeNull(); // findUnique ainda roda, mas hash nunca casa
    expect(vi.mocked(prisma.aPIKey.findUnique)).toHaveBeenCalledTimes(1); // só 'bhk_' passou do prefixo
  });

  it('chave inexistente, revogada ou expirada retornam null indistinguível', async () => {
    vi.mocked(prisma.aPIKey.findUnique).mockResolvedValueOnce(null); // inexistente
    expect(await verifyApiKey('bhk_x')).toBeNull();

    vi.mocked(prisma.aPIKey.findUnique).mockResolvedValueOnce(
      dbRow({ revokedAt: new Date() }) as never,
    );
    expect(await verifyApiKey('bhk_x')).toBeNull();

    vi.mocked(prisma.aPIKey.findUnique).mockResolvedValueOnce(
      dbRow({ expiresAt: new Date(Date.now() - 1000) }) as never,
    );
    expect(await verifyApiKey('bhk_x')).toBeNull();
  });

  it('chave válida retorna id+organizationId+scopes e dispara lastUsedAt só se stale', async () => {
    vi.mocked(prisma.aPIKey.findUnique).mockResolvedValueOnce(dbRow() as never);
    const key = await verifyApiKey('bhk_valid');
    expect(key).toEqual({ id: 'key-1', organizationId: ORG_A, scopes: ['crm:read'] });
    // lastUsedAt null → stale → update fire-and-forget agendado
    await vi.waitFor(() => {
      expect(vi.mocked(prisma.aPIKey.update)).toHaveBeenCalledWith({
        where: { id: 'key-1' },
        data: { lastUsedAt: expect.any(Date) },
      });
    });
  });

  it('lastUsedAt recente (<5min) NÃO gera update — throttle de telemetria', async () => {
    vi.mocked(prisma.aPIKey.findUnique).mockResolvedValueOnce(
      dbRow({ lastUsedAt: new Date(Date.now() - 60 * 1000) }) as never,
    );
    await verifyApiKey('bhk_valid');
    await new Promise((r) => setTimeout(r, 10));
    expect(vi.mocked(prisma.aPIKey.update)).not.toHaveBeenCalled();
  });
});

describe('apiKeyMatchesScope', () => {
  const key = (scopes: string[]) => ({ id: 'k', organizationId: ORG_A, scopes });

  it('lista vazia NÃO satisfaz escopo algum (fail-closed, FIX-AUTH-3-20261215)', () => {
    expect(apiKeyMatchesScope(key([]), 'qualquer:coisa')).toBe(false);
  });
  it("'*' = acesso total", () => {
    expect(apiKeyMatchesScope(key(['*']), 'crm:write')).toBe(true);
  });
  it('match exato de escopo', () => {
    expect(apiKeyMatchesScope(key(['crm:read']), 'crm:read')).toBe(true);
    expect(apiKeyMatchesScope(key(['crm:read']), 'crm:write')).toBe(false);
    expect(apiKeyMatchesScope(key(['crm:read']), 'crm')).toBe(false); // sem prefixo coringa
  });
});
