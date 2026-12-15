import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/prisma.js', () => ({ prisma: { aPIKey: {} } }));

import { createApiKeySchema } from '../apiKey.routes.js';
import { API_KEY_SCOPES, InvalidApiKeyScopeError, validateApiKeyScopes } from '../apiKey.scopes.js';
import { apiKeyMatchesScope, createApiKey, type VerifiedApiKey } from '../apiKey.service.js';

function key(scopes: string[]): VerifiedApiKey {
  return { id: 'key-1', organizationId: 'org-1', scopes };
}

// Caracterização do lote A3 (decisão Marcelo 2026-12-12): escopo vazio e
// curinga '*' NÃO dão acesso; só escopo explícito do catálogo concede.
// Antes da correção, os dois primeiros casos retornavam true (2 falhas).
describe('apiKeyMatchesScope (A3)', () => {
  it('nega chave sem escopos', () => {
    expect(apiKeyMatchesScope(key([]), 'leads:read')).toBe(false);
  });

  it('nega chave com curinga', () => {
    expect(apiKeyMatchesScope(key(['*']), 'leads:read')).toBe(false);
  });

  it('concede apenas o escopo explícito', () => {
    expect(apiKeyMatchesScope(key(['leads:read']), 'leads:read')).toBe(true);
    expect(apiKeyMatchesScope(key(['leads:read']), 'leads:write')).toBe(false);
  });

  it('nega escopo exigido fora do catálogo, mesmo se gravado na chave', () => {
    expect(apiKeyMatchesScope(key(['crm:read']), 'crm:read')).toBe(false);
    expect(apiKeyMatchesScope(key(['webhooks:manage']), 'webhooks:manage')).toBe(false);
  });
});

describe('validateApiKeyScopes (A3)', () => {
  it('aceita escopos do catálogo e remove duplicados', () => {
    expect(validateApiKeyScopes(['leads:read', 'leads:read', 'reports:read'])).toEqual([
      'leads:read',
      'reports:read',
    ]);
    expect(API_KEY_SCOPES).not.toContain('webhooks:manage');
  });

  it.each([
    { scopes: [] as string[] },
    { scopes: ['*'] },
    { scopes: ['crm:read'] },
    { scopes: ['webhooks:manage'] },
    { scopes: ['leads:read', '*'] },
  ])('rejeita $scopes', ({ scopes }) => {
    expect(() => validateApiKeyScopes(scopes)).toThrow(InvalidApiKeyScopeError);
  });
});

describe('criação de API key (A3)', () => {
  it('schema exige ao menos um escopo do catálogo', () => {
    expect(createApiKeySchema.safeParse({ name: 'x' }).success).toBe(false);
    expect(createApiKeySchema.safeParse({ name: 'x', scopes: [] }).success).toBe(false);
    expect(createApiKeySchema.safeParse({ name: 'x', scopes: ['*'] }).success).toBe(false);
    expect(createApiKeySchema.safeParse({ name: 'x', scopes: ['webhooks:manage'] }).success).toBe(
      false,
    );
    const ok = createApiKeySchema.safeParse({
      name: 'x',
      scopes: ['leads:read', 'leads:read'],
    });
    expect(ok.success && ok.data.scopes).toEqual(['leads:read']);
  });

  it('service rejeita escopo inválido antes de tocar o banco', async () => {
    await expect(
      createApiKey({
        organizationId: 'org-1',
        createdByUserId: 'user-1',
        name: 'x',
        scopes: [],
      }),
    ).rejects.toThrow(InvalidApiKeyScopeError);
  });
});
