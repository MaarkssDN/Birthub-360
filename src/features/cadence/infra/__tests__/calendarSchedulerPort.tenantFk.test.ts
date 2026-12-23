import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Despacho direto HYPERION 16/12/2026 13:32 BRT: `PrismaCalendarSchedulerPort`
 * criava evento externo no Google e gravava CadenceCalendarEvent (FK simples
 * leadId) sem conferir o lead no tenant do draft.
 */
const m = vi.hoisted(() => ({
  leadFindFirst: vi.fn(),
  cadenceRunFindFirst: vi.fn(),
  calendarEventCreate: vi.fn(),
  createCalendarEvent: vi.fn(),
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    lead: { findFirst: m.leadFindFirst },
    cadenceRun: { findFirst: m.cadenceRunFindFirst },
    cadenceCalendarEvent: { create: m.calendarEventCreate },
  },
}));

vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('../../../integrations/google/google.service.js', () => ({
  createCalendarEvent: m.createCalendarEvent,
}));

vi.mock('../../../../lib/email/mailer.js', () => ({
  MailerNotConfiguredError: class extends Error {},
  sendEmail: vi.fn(),
}));

import { prismaCalendarSchedulerPort } from '../PrismaCalendarSchedulerPort.js';

const draft = {
  organizationId: 'org-a',
  leadId: 'lead-1',
  title: 'Reunião',
  start: new Date('2026-12-17T14:00:00Z'),
  end: new Date('2026-12-17T15:00:00Z'),
  attendeeEmails: ['lead@example.com'],
  confirmationEvidenceType: 'manual-verified',
  confirmationEvidenceRef: 'note-1',
  ownerUserId: 'user-1',
} as never;

beforeEach(() => {
  vi.clearAllMocks();
  m.cadenceRunFindFirst.mockResolvedValue(null);
  m.calendarEventCreate.mockResolvedValue({ id: 'evt-1' });
  m.createCalendarEvent.mockResolvedValue({
    googleEventId: 'g-1',
    meetUrl: null,
    iCalUID: 'uid-1',
  });
});

describe('PrismaCalendarSchedulerPort — guarda de FK por tenant', () => {
  it('lead de outro tenant: rejeita antes do Google e do registro local', async () => {
    m.leadFindFirst.mockResolvedValue(null);
    await expect(prismaCalendarSchedulerPort.createEvent(draft)).rejects.toThrow(
      'Lead vinculado não encontrado nesta organização.',
    );
    expect(m.createCalendarEvent).not.toHaveBeenCalled();
    expect(m.calendarEventCreate).not.toHaveBeenCalled();
  });

  it('lead do próprio tenant: cria evento e registro local', async () => {
    m.leadFindFirst.mockResolvedValue({ id: 'lead-1' });
    await prismaCalendarSchedulerPort.createEvent(draft);
    expect(m.createCalendarEvent).toHaveBeenCalledTimes(1);
    expect(m.calendarEventCreate).toHaveBeenCalledTimes(1);
  });
});
