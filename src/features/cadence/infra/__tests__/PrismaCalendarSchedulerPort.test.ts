import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalendarEventDraft } from '../../domain/scheduling.js';

/**
 * ONDA-022-P2 / PEND-138 (revalidação conjunta com ONDA-027): o caminho "fallback-event" de
 * `PrismaCalendarSchedulerPort.createEvent` — quando `createCalendarEvent` (Google) falha, o
 * registro local DEVE ser persistido mesmo assim, com `googleEventId` sintético
 * `fallback-event-<uuid>`, `meetUrl`/`iCalUID` nulos e o erro logado (best-effort sync: o
 * agendamento comercial não depende do Google). Historicamente este assert nunca rodou por
 * ausência de Docker/Postgres; aqui ele é coberto em UNIT com TODOS os efeitos externos
 * mockados (google.service, prisma, mailer, env, logger) — sem rede, sem banco, sem Docker.
 * A perna "persistência real no Postgres" continua dependendo de infra isolada (ONDA-033/027).
 */

const createCalendarEventMock = vi.fn();
const cadenceRunFindFirst = vi.fn();
const cadenceCalendarEventCreate = vi.fn();
const sendEmailMock = vi.fn();

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    cadenceRun: { findFirst: (...args: unknown[]) => cadenceRunFindFirst(...args) },
    cadenceCalendarEvent: { create: (...args: unknown[]) => cadenceCalendarEventCreate(...args) },
  },
}));

vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('../../../../config/env.js', () => ({
  env: { SMTP_FROM: undefined, SMTP_USER: undefined },
}));

vi.mock('../../../../lib/email/mailer.js', () => ({
  sendEmail: (...args: unknown[]) => sendEmailMock(...args),
  MailerNotConfiguredError: class MailerNotConfiguredError extends Error {},
}));

vi.mock('../../../../lib/email/meetingInvite.js', () => ({
  buildMeetingInviteEmail: vi.fn(() => ({
    subject: 'Reunião',
    text: 'texto',
    html: '<p>html</p>',
    icalEvent: { uid: 'x' },
  })),
}));

vi.mock('../../../integrations/google/google.service.js', () => ({
  createCalendarEvent: (...args: unknown[]) => createCalendarEventMock(...args),
}));

import { prismaCalendarSchedulerPort } from '../PrismaCalendarSchedulerPort.js';

function makeDraft(): CalendarEventDraft {
  return {
    organizationId: 'org-1',
    leadId: 'lead-1',
    start: new Date('2026-12-01T14:00:00Z'),
    end: new Date('2026-12-01T15:00:00Z'),
    attendeeEmails: ['lead@example.com', 'owner@example.com'],
    ownerUserId: 'user-1',
    title: 'Reunião comercial — Lead Teste',
    confirmationEvidenceType: 'lead-calendar-reply',
    confirmationEvidenceRef: 'msg-123',
  };
}

describe('PrismaCalendarSchedulerPort.createEvent — fallback-event (PEND-138)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cadenceRunFindFirst.mockResolvedValue({ id: 'run-1' });
    cadenceCalendarEventCreate.mockResolvedValue({});
  });

  it('Google OK → persiste googleEventId real, meetUrl e iCalUID do Google', async () => {
    createCalendarEventMock.mockResolvedValue({
      googleEventId: 'google-evt-1',
      meetUrl: 'https://meet.google.com/abc-defg-hij',
      iCalUID: 'ical-1@google.com',
    });

    const result = await prismaCalendarSchedulerPort.createEvent(makeDraft());

    expect(result).toEqual({
      googleEventId: 'google-evt-1',
      meetUrl: 'https://meet.google.com/abc-defg-hij',
      iCalUID: 'ical-1@google.com',
    });
    expect(cadenceCalendarEventCreate).toHaveBeenCalledTimes(1);
    const data = cadenceCalendarEventCreate.mock.calls[0][0].data;
    expect(data.googleEventId).toBe('google-evt-1');
    expect(data.meetUrl).toBe('https://meet.google.com/abc-defg-hij');
    expect(data.iCalUID).toBe('ical-1@google.com');
    expect(data.cadenceRunId).toBe('run-1');
    expect(data.confirmationEvidenceType).toBe('LeadCalendarReply');
    // SMTP não configurado no mock → nenhum convite disparado.
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it('Google FALHA → persiste mesmo assim com googleEventId fallback-event-<uuid>, meet/iCal nulos', async () => {
    createCalendarEventMock.mockRejectedValue(new Error('google 500'));

    const result = await prismaCalendarSchedulerPort.createEvent(makeDraft());

    expect(result.googleEventId).toMatch(/^fallback-event-[0-9a-f-]{36}$/);
    expect(result.meetUrl).toBeNull();
    expect(result.iCalUID).toBeNull();

    expect(cadenceCalendarEventCreate).toHaveBeenCalledTimes(1);
    const data = cadenceCalendarEventCreate.mock.calls[0][0].data;
    expect(data.googleEventId).toBe(result.googleEventId);
    expect(data.meetUrl).toBeNull();
    expect(data.iCalUID).toBeNull();
    // O rascunho comercial continua íntegro — fallback não pode perder tenant/lead/evidência.
    expect(data.organizationId).toBe('org-1');
    expect(data.leadId).toBe('lead-1');
    expect(data.confirmationEvidenceRef).toBe('msg-123');
    expect(data.scheduledStart).toEqual(new Date('2026-12-01T14:00:00Z'));
  });

  it('Sem CadenceRun ativo → cadenceRunId null, evento local ainda persistido', async () => {
    createCalendarEventMock.mockRejectedValue(new Error('google 500'));
    cadenceRunFindFirst.mockResolvedValue(null);

    const result = await prismaCalendarSchedulerPort.createEvent(makeDraft());

    expect(result.googleEventId).toMatch(/^fallback-event-/);
    const data = cadenceCalendarEventCreate.mock.calls[0][0].data;
    expect(data.cadenceRunId).toBeNull();
  });
});
