/**
 * FIX-CADENCIAS-44 — lista de bloqueio de voz copiada não contorna o opt-out.
 *
 * Cópia de PDF/planilha/página ou chamador interno/IA traz tenant/lead/origem
 * em largura total ou com zero-width. O opt-out unificado já limpa a
 * identidade, mas a `CallSuppression` (fonte histórica só de voz) consultava
 * e gravava crus: bloqueio legado só nela escapava da consulta em variante,
 * e registro novo em variante gravava em tenant fantasma.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    callSuppression: { findUnique: vi.fn(), upsert: vi.fn(), findMany: vi.fn() },
  },
}));

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const isOptedOutMock = vi.fn().mockResolvedValue(false);
const recordUnifiedOptOutMock = vi.fn().mockResolvedValue({ id: 'optout-1' });
vi.mock('@/features/cadence/application/optOutService', () => ({
  isOptedOut: (...args: unknown[]) => isOptedOutMock(...args),
  recordOptOut: (...args: unknown[]) => recordUnifiedOptOutMock(...args),
}));

import {
  isSuppressed,
  listSuppressions,
  recordOptOut,
} from '@/features/integrations/birth-voice/callSuppression.service';
import { prisma } from '@/lib/prisma';

const suppressionMock = prisma.callSuppression as unknown as {
  findUnique: ReturnType<typeof vi.fn>;
  upsert: ReturnType<typeof vi.fn>;
  findMany: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  vi.clearAllMocks();
  suppressionMock.findUnique.mockResolvedValue(null);
  suppressionMock.upsert.mockResolvedValue({});
  suppressionMock.findMany.mockResolvedValue([]);
  isOptedOutMock.mockResolvedValue(false);
  recordUnifiedOptOutMock.mockResolvedValue({ id: 'optout-1' });
});

describe('FIX-CADENCIAS-44 — supressão de voz copiada', () => {
  it('consulta a CallSuppression no tenant limpo com lead/e-mail limpos', async () => {
    suppressionMock.findUnique.mockResolvedValue({ id: 'sup-1' });

    await expect(
      isSuppressed('ｏｒｇ-１\ufeff', '（１１） ９９９９９-８８８８', {
        leadId: 'ｌｅａｄ-９\u200b',
        email: 'Ａｎａ＠Ｅｘｅｍｐｌｏ．ｃｏｍ',
      }),
    ).resolves.toBe(true);

    expect(suppressionMock.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId_phoneE164: { organizationId: 'org-1', phoneE164: '+5511999998888' },
        },
      }),
    );
    expect(isOptedOutMock).toHaveBeenCalledWith(
      expect.anything(),
      'org-1',
      { leadId: 'lead-9', email: 'ana@exemplo.com', phoneE164: '+5511999998888' },
      'voice',
    );
  });

  it('tenant só-invisível é fail-closed sem consultar fantasma', async () => {
    await expect(isSuppressed('\u200b\ufeff', '+5511999998888')).resolves.toBe(true);
    expect(suppressionMock.findUnique).not.toHaveBeenCalled();
    expect(isOptedOutMock).not.toHaveBeenCalled();
  });

  it('grava bloqueio em variante na forma limpa nas duas fontes', async () => {
    await expect(
      recordOptOut({
        organizationId: 'ｏｒｇ-１\ufeff',
        phone: '（１１） ９９９９９-８８８８',
        source: 'ｃａｌｌ-ｏｐｔ-ｏｕｔ\u200b' as never,
        reason: 'Pedido\u200b na ligação',
        evidence: 'não\ufeff me ligue mais',
        leadId: 'ｌｅａｄ-９\u200b',
      }),
    ).resolves.toBe(true);

    expect(suppressionMock.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId_phoneE164: { organizationId: 'org-1', phoneE164: '+5511999998888' },
        },
        create: expect.objectContaining({
          organizationId: 'org-1',
          phoneE164: '+5511999998888',
          source: 'call-opt-out',
          reason: 'Pedido na ligação',
          leadId: 'lead-9',
        }),
      }),
    );
    expect(recordUnifiedOptOutMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        organizationId: 'org-1',
        scope: 'voice',
        subject: { leadId: 'lead-9', phoneE164: '+5511999998888' },
        originChannel: 'voice',
        reason: 'Pedido na ligação',
        evidence: 'não me ligue mais',
      }),
    );
  });

  it('tenant só-invisível não grava bloqueio fantasma e lista no tenant limpo', async () => {
    await expect(
      recordOptOut({ organizationId: '\u200b', phone: '+5511999998888', source: 'manual' }),
    ).resolves.toBe(false);
    expect(suppressionMock.upsert).not.toHaveBeenCalled();
    expect(recordUnifiedOptOutMock).not.toHaveBeenCalled();

    await listSuppressions('ｏｒｇ-１\ufeff');
    expect(suppressionMock.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: 'org-1' } }),
    );

    await expect(listSuppressions('\u200b')).resolves.toEqual([]);
    expect(suppressionMock.findMany).toHaveBeenCalledTimes(1);
  });
});
