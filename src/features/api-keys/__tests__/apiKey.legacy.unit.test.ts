import { beforeEach, describe, expect, it, vi } from 'vitest';

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock('../../../lib/prisma.js', () => ({ prisma: { aPIKey: { findMany } } }));

import { classifyApiKeyScopes, summarizeLegacyApiKeys } from '../apiKey.scopes.js';
import { listApiKeys } from '../apiKey.service.js';

// Relatório de chaves legadas (spec L1.3): inerte é quem não tem nenhum
// escopo concedível. Mista válida+inválida NÃO é inerte — o válido concede
// (fail-closed por escopo, A3) e o inválido só é listado p/ limpeza.
describe('classifyApiKeyScopes (legadas)', () => {
  it('vazia é inerte (empty)', () => {
    expect(classifyApiKeyScopes([])).toEqual({
      legacyInert: true,
      legacyReason: 'empty',
      invalidScopes: [],
    });
  });

  it('só curinga é inerte (wildcard)', () => {
    expect(classifyApiKeyScopes(['*'])).toEqual({
      legacyInert: true,
      legacyReason: 'wildcard',
      invalidScopes: ['*'],
    });
  });

  it('só desconhecido é inerte (no_grantable_scope)', () => {
    expect(classifyApiKeyScopes(['crm:read'])).toEqual({
      legacyInert: true,
      legacyReason: 'no_grantable_scope',
      invalidScopes: ['crm:read'],
    });
  });

  it('só reservado webhooks:manage é inerte', () => {
    expect(classifyApiKeyScopes(['webhooks:manage'])).toEqual({
      legacyInert: true,
      legacyReason: 'no_grantable_scope',
      invalidScopes: ['webhooks:manage'],
    });
  });

  it('válida não é legada', () => {
    expect(classifyApiKeyScopes(['leads:read', 'reports:read'])).toEqual({
      legacyInert: false,
      legacyReason: null,
      invalidScopes: [],
    });
  });

  it('mista válida+inválida não é inerte, mas lista o inválido', () => {
    expect(classifyApiKeyScopes(['leads:read', '*', 'crm:read', '*'])).toEqual({
      legacyInert: false,
      legacyReason: null,
      invalidScopes: ['*', 'crm:read'],
    });
  });
});

describe('listApiKeys + resumo legado (isolamento por org)', () => {
  beforeEach(() => findMany.mockReset());

  it('consulta só a org pedida e classifica cada chave sem expor hash', async () => {
    const base = {
      createdAt: new Date('2026-12-01T00:00:00Z'),
      expiresAt: null,
      lastUsedAt: null,
      revokedAt: null,
      keyHash: 'segredo-nunca-expor',
    };
    findMany.mockResolvedValue([
      { ...base, id: 'k1', name: 'legada-vazia', scopes: [] },
      { ...base, id: 'k2', name: 'legada-curinga', scopes: ['*'] },
      { ...base, id: 'k3', name: 'valida', scopes: ['leads:read'] },
      { ...base, id: 'k4', name: 'mista', scopes: ['deals:read', 'webhooks:manage'] },
    ]);

    const keys = await listApiKeys('org-a');

    expect(findMany).toHaveBeenCalledWith({
      where: { organizationId: 'org-a' },
      orderBy: { createdAt: 'desc' },
    });
    expect(keys.map((k) => [k.id, k.legacyInert, k.legacyReason])).toEqual([
      ['k1', true, 'empty'],
      ['k2', true, 'wildcard'],
      ['k3', false, null],
      ['k4', false, null],
    ]);
    expect(keys[3].invalidScopes).toEqual(['webhooks:manage']);
    expect(JSON.stringify(keys)).not.toContain('segredo-nunca-expor');
    expect(summarizeLegacyApiKeys(keys)).toEqual({ total: 4, legacyInert: 2, revoked: 0 });
  });

  it('revogada conta em revoked sem virar legada inerte', () => {
    expect(
      summarizeLegacyApiKeys([
        { scopes: ['leads:read'], revokedAt: new Date('2026-12-10T00:00:00Z') },
        { scopes: ['leads:read'], revokedAt: null },
        { scopes: [] },
      ]),
    ).toEqual({ total: 3, legacyInert: 1, revoked: 1 });
  });

  it('org sem chaves resume zero', async () => {
    findMany.mockResolvedValue([]);
    const keys = await listApiKeys('org-b');
    expect(summarizeLegacyApiKeys(keys)).toEqual({ total: 0, legacyInert: 0, revoked: 0 });
  });
});
