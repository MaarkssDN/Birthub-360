// Prova do R1 (G4 Silas): inventário de chaves existentes por escopo, somente
// leitura, com dados SINTÉTICOS (scripts/api-keys/inventory.sample.json). Não
// toca banco, rede nem trava de ativação.

import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/prisma.js', () => ({ prisma: { aPIKey: {}, featureFlag: {} } }));

import {
  type ApiKeyInventoryInput,
  buildApiKeyInventory,
  findSecretFieldsInInventoryInput,
} from '../apiKey.inventory.js';
import { summarizeLegacyApiKeys } from '../apiKey.scopes.js';
import { summarizeApiKeyScopes } from '../apiKey.status.js';

const NOW = new Date('2026-12-13T12:00:00.000Z');
const sample = JSON.parse(
  readFileSync('scripts/api-keys/inventory.sample.json', 'utf8'),
) as ApiKeyInventoryInput[];

describe('R1 — inventário somente leitura de chaves existentes (sintético)', () => {
  it('conta por organização e por escopo; legadas, revogadas e expiradas ficam fora das utilizáveis', () => {
    const inventory = buildApiKeyInventory(sample, NOW);
    expect(inventory.activates).toBe(false);
    expect(inventory.generatedAt).toBe(NOW.toISOString());
    expect(inventory.organizations.map((o) => o.organizationId)).toEqual([
      'synthetic-org-a',
      'synthetic-org-b',
      'synthetic-org-c',
    ]);
    const [a, b, c] = inventory.organizations;
    expect(a).toMatchObject({
      totalKeys: 5,
      revoked: 1,
      expired: 0,
      legacyInert: 2,
      legacyByReason: { empty: 1, wildcard: 1, no_grantable_scope: 0 },
      withInvalidScopes: 1,
      usable: 2,
      usableWithWriteScope: 1,
      usableByScope: {
        'leads:read': 2,
        'leads:write': 1,
        'contacts:read': 1,
        'deals:read': 0,
        'deals:write': 0,
        'reports:read': 0,
      },
    });
    expect(b).toMatchObject({
      totalKeys: 3,
      expired: 1,
      legacyInert: 1,
      legacyByReason: { empty: 0, wildcard: 0, no_grantable_scope: 1 },
      withInvalidScopes: 2,
      usable: 1,
      usableWithWriteScope: 1,
      usableByScope: { 'deals:read': 1, 'deals:write': 1, 'reports:read': 1, 'leads:read': 0 },
    });
    expect(c).toMatchObject({ totalKeys: 1, usable: 1, usableWithWriteScope: 0 });
    expect(inventory.totals).toMatchObject({
      totalKeys: 9,
      revoked: 1,
      expired: 1,
      legacyInert: 3,
      usable: 4,
      usableWithWriteScope: 2,
    });
  });

  it('é consistente com o resumo ADMIN existente (apiKey.status/legacySummary) em cada org', () => {
    const inventory = buildApiKeyInventory(sample, NOW);
    for (const org of inventory.organizations) {
      const keys = sample.filter((k) => k.organizationId === org.organizationId) as Array<
        ApiKeyInventoryInput & { scopes: string[] }
      >;
      const scopeSummary = summarizeApiKeyScopes(keys, NOW);
      expect(org.usable).toBe(scopeSummary.usableKeys);
      expect(org.usableByScope).toEqual(scopeSummary.byScope);
      const legacy = summarizeLegacyApiKeys(keys);
      expect(org.totalKeys).toBe(legacy.total);
      expect(org.legacyInert).toBe(legacy.legacyInert);
      expect(org.revoked).toBe(legacy.revoked);
    }
  });

  it('a saída só tem contagens: sem id de chave, hash ou nome', () => {
    const serialized = JSON.stringify(buildApiKeyInventory(sample, NOW));
    expect(serialized).not.toContain('synthetic-key-');
    expect(serialized).not.toMatch(/keyHash|"name"|bhk_/);
  });

  it('scopes que não é array de strings (Json do banco) conta como legada vazia, não quebra', () => {
    const inventory = buildApiKeyInventory(
      [
        { organizationId: 'o', scopes: null },
        { organizationId: 'o', scopes: { '0': 'leads:read' } },
        { organizationId: 'o', scopes: ['leads:read', 42] },
      ],
      NOW,
    );
    expect(inventory.totals).toMatchObject({ totalKeys: 3, legacyInert: 2, usable: 1 });
    expect(inventory.totals.legacyByReason.empty).toBe(2);
  });

  it('recusa entrada com campo de segredo (o inventário trabalha só com metadados)', () => {
    expect(findSecretFieldsInInventoryInput(sample)).toEqual([]);
    expect(
      findSecretFieldsInInventoryInput([{ organizationId: 'o', scopes: [], keyHash: 'x' }]),
    ).toEqual(['keyHash']);
  });
});
