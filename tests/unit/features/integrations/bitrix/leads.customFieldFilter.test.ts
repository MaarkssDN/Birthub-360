import { beforeEach, describe, expect, it, vi } from 'vitest';

const callBitrixMock = vi.fn();
vi.mock('@/features/integrations/bitrix/service/client', () => ({
  callBitrix: (...a: unknown[]) => callBitrixMock(...a),
  getConnectionWebhookUrl: vi.fn().mockResolvedValue('https://x.bitrix24.com/rest/1/tok/'),
  getStatusLabels: vi.fn().mockResolvedValue(new Map()),
}));
vi.mock('@/lib/prisma', () => ({
  prisma: { lead: { findMany: vi.fn().mockResolvedValue([]) } },
  runInTransaction: vi.fn(),
}));
vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('@/lib/queue/enrichment.queue', () => ({ enrichmentQueue: null }));

import { listBitrixLeads } from '@/features/integrations/bitrix/service/leads';

beforeEach(() => {
  vi.clearAllMocks();
  callBitrixMock.mockResolvedValue({ result: [], total: 0 });
});

async function filterSent(filters: Record<string, string>) {
  await listBitrixLeads('org-1', 'conn-1', 0, filters);
  return callBitrixMock.mock.calls[0][2].filter as Record<string, unknown>;
}

describe('listBitrixLeads — chave do filtro customFieldCode', () => {
  it('código UF_CRM_* válido entra no filtro (normalizado)', async () => {
    const filter = await filterSent({ customFieldCode: 'uf_crm_123', customFieldValue: ' x ' });
    expect(filter).toEqual({ UF_CRM_123: 'x' });
  });

  it.each(['__proto__', 'constructor', 'prototype', 'TITLE', 'UF_CRM_a-b', ''])(
    'código %j é ignorado: o filtro nunca ganha chave fora do padrão',
    async (customFieldCode) => {
      const filter = await filterSent({ customFieldCode, customFieldValue: 'x' });
      expect(Object.keys(filter)).toEqual([]);
      expect(Object.getPrototypeOf(filter)).toBe(Object.prototype);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    },
  );

  it('código válido sem valor é ignorado', async () => {
    const filter = await filterSent({ customFieldCode: 'UF_CRM_1', customFieldValue: '  ' });
    expect(filter).toEqual({});
  });
});
