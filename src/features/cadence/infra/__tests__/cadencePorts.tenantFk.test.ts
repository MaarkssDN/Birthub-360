import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Lote 43 (HYPERION/MSG-20261215-0739): ports de cadência gravavam Note /
 * ConversationSignal / TimelineEvent com FK simples leadId sem conferir o
 * lead no tenant — o port de confirmação de reunião recebia organizationId
 * e o ignorava.
 */
const m = vi.hoisted(() => ({
  leadFindFirst: vi.fn(),
  noteCreate: vi.fn(),
  signalCreate: vi.fn(),
  timelineCreate: vi.fn(),
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    lead: { findFirst: m.leadFindFirst },
    note: { create: m.noteCreate },
    conversationSignal: { create: m.signalCreate },
    timelineEvent: { create: m.timelineCreate },
  },
}));

vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { prismaConversationSignalPort } from '../PrismaConversationSignalPort.js';
import { prismaMeetingConfirmationNotePort } from '../PrismaMeetingConfirmationNotePort.js';

beforeEach(() => {
  vi.clearAllMocks();
  m.noteCreate.mockResolvedValue({ id: 'note-1' });
  m.signalCreate.mockResolvedValue({ id: 'sig-1' });
  m.timelineCreate.mockResolvedValue({ id: 'tl-1' });
});

describe('PrismaMeetingConfirmationNotePort — guarda de FK por tenant', () => {
  const input = {
    organizationId: 'org-a',
    leadId: 'lead-1',
    authorUserId: 'user-1',
    scheduledStart: new Date('2026-12-17T14:00:00Z'),
    scheduledEnd: new Date('2026-12-17T15:00:00Z'),
  };

  it('lead de outro tenant: rejeita sem gravar Note', async () => {
    m.leadFindFirst.mockResolvedValue(null);
    await expect(prismaMeetingConfirmationNotePort.createConfirmationNote(input)).rejects.toThrow(
      'Lead vinculado não encontrado nesta organização.',
    );
    expect(m.noteCreate).not.toHaveBeenCalled();
  });

  it('lead do próprio tenant: grava Note de evidência', async () => {
    m.leadFindFirst.mockResolvedValue({ id: 'lead-1' });
    await expect(prismaMeetingConfirmationNotePort.createConfirmationNote(input)).resolves.toEqual(
      { id: 'note-1' },
    );
    expect(m.noteCreate).toHaveBeenCalledTimes(1);
  });
});

describe('PrismaConversationSignalPort — guarda de FK por tenant', () => {
  const draft = {
    organizationId: 'org-a',
    leadId: 'lead-1',
    channel: 'email',
    messageCount: 1,
    intent: 'interested',
    urgency: 'low',
    objections: [],
    budgetMentioned: false,
    nextStep: null,
    summary: 'resumo',
    confidence: 0.9,
    rawModelOutput: null,
  } as never;

  it('lead de outro tenant: rejeita sem gravar sinal nem timeline', async () => {
    m.leadFindFirst.mockResolvedValue(null);
    await expect(prismaConversationSignalPort.record(draft)).rejects.toThrow(
      'Lead vinculado não encontrado nesta organização.',
    );
    expect(m.signalCreate).not.toHaveBeenCalled();
    expect(m.timelineCreate).not.toHaveBeenCalled();
  });

  it('lead do próprio tenant: grava sinal e timeline', async () => {
    m.leadFindFirst.mockResolvedValue({ id: 'lead-1' });
    await prismaConversationSignalPort.record(draft);
    expect(m.signalCreate).toHaveBeenCalledTimes(1);
    expect(m.timelineCreate).toHaveBeenCalledTimes(1);
  });
});
