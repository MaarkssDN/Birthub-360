import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DealClosureEvent } from '../../../../shared/domain/dealClosure.js';

/**
 * FIX-CRM-RECEITA-25: o domínio (`dealClosure.ts`, frente 18) já limpa a cópia,
 * mas a fronteira Prisma do gate seguia crua para chamador direto/interno —
 * tenant/lead/autor em variante consultavam fantasma (404 falso) ou gravavam
 * autor fantasma, e tipo/evidência/ator em variante gravavam enum indefinido
 * ou referência incasável. Só-invisível passava como presente.
 */
const prismaMock = {
  lead: { findFirst: vi.fn() },
  note: { create: vi.fn() },
  dealClosureEvent: { create: vi.fn() },
};

vi.mock('../../../../lib/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { prismaDealClosureGate } = await import('../PrismaDealClosureGate.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('PrismaDealClosureGate — cópia fullwidth/invisível (FIX-CRM-RECEITA-25)', () => {
  it('createConfirmationNote: tenant/lead/autor em variante casam a forma limpa', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ id: 'lead-1' });
    prismaMock.note.create.mockResolvedValue({ id: 'note-1' });

    const result = await prismaDealClosureGate.createConfirmationNote({
      organizationId: 'ｏｒｇ-１\ufeff',
      leadId: 'ｌｅａｄ-１\u200b',
      authorUserId: 'ｕｓｅｒ-１\u200b',
    });

    expect(result).toEqual({ id: 'note-1' });
    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'lead-1', organizationId: 'org-1', deletedAt: null },
      }),
    );
    expect(prismaMock.note.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ leadId: 'lead-1', author: 'user-1' }),
      }),
    );
  });

  it('createConfirmationNote: só-invisível é 400 sem consultar nem gravar', async () => {
    await expect(
      prismaDealClosureGate.createConfirmationNote({
        organizationId: '\u200b\ufeff',
        leadId: 'lead-1',
        authorUserId: 'user-1',
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      prismaDealClosureGate.createConfirmationNote({
        organizationId: 'org-1',
        leadId: 'lead-1',
        authorUserId: '\u200b',
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    expect(prismaMock.lead.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.note.create).not.toHaveBeenCalled();
  });

  it('saveDealClosureEvent: evento completo em variante grava limpo com enum válido', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ id: 'lead-1' });
    prismaMock.dealClosureEvent.create.mockResolvedValue({});

    const event = {
      id: 'ｅｖｔ-１\u200b',
      organizationId: 'ｏｒｇ-１\ufeff',
      leadId: 'ｌｅａｄ-１\u200b',
      type: 'ｐａｙｍｅｎｔ_ｃｏｎｆｉｒｍｅｄ\u200b',
      evidenceRef: 'ｄｏｃ-１\u200b',
      triggeredBy: 'ｕｓｅｒ-１\u200b',
      occurredAt: new Date('2026-12-20T12:00:00Z'),
    } as unknown as DealClosureEvent;
    await prismaDealClosureGate.saveDealClosureEvent(event);

    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'lead-1', organizationId: 'org-1', deletedAt: null },
      }),
    );
    expect(prismaMock.dealClosureEvent.create).toHaveBeenCalledWith({
      data: {
        id: 'evt-1',
        organizationId: 'org-1',
        leadId: 'lead-1',
        type: 'PaymentConfirmed',
        evidenceRef: 'doc-1',
        triggeredBy: 'user-1',
        occurredAt: event.occurredAt,
      },
    });
  });

  it('saveDealClosureEvent: tipo fora do domínio ou evidência só-invisível é 400 sem gravar', async () => {
    const base = {
      id: 'evt-1',
      organizationId: 'org-1',
      leadId: 'lead-1',
      type: 'payment_confirmed',
      evidenceRef: 'doc-1',
      triggeredBy: 'user-1',
      occurredAt: new Date(),
    };
    await expect(
      prismaDealClosureGate.saveDealClosureEvent({
        ...base,
        type: 'ａｉ_ｉｎｆｅｒｒｅｄ',
      } as unknown as DealClosureEvent),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      prismaDealClosureGate.saveDealClosureEvent({
        ...base,
        evidenceRef: '\u200b\ufeff',
      } as DealClosureEvent),
    ).rejects.toMatchObject({ statusCode: 400 });

    expect(prismaMock.dealClosureEvent.create).not.toHaveBeenCalled();
  });
});
