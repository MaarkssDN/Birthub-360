import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * FIX-AGENDA-67 — o encerramento de cadência do booking público usava
 * `findFirst`: só o primeiro CadenceRun ativo casado por lead/e-mail/telefone
 * era encerrado. Quem estava em duas cadências (ou com leads duplicados do
 * mesmo e-mail/telefone) seguia recebendo toques das demais depois de já ter
 * agendado a reunião. Todos os runs ativos casados encerram, cada um com seu
 * evento de calendário; nenhum run, nenhum evento.
 */

const publicBookingLinkFindUnique = vi.fn();
const userFindUnique = vi.fn();
const organizationFindUnique = vi.fn();
const companyUpsert = vi.fn();
const contactFindFirst = vi.fn();
const contactCreate = vi.fn();
const leadCreate = vi.fn();
const activityFindMany = vi.fn();
const activityCreate = vi.fn();
const cadenceRunFindFirst = vi.fn();
const cadenceRunFindMany = vi.fn();
const cadenceRunUpdate = vi.fn();
const cadenceCalendarEventCreate = vi.fn();

vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: {
    publicBookingLink: { findUnique: (...a: unknown[]) => publicBookingLinkFindUnique(...a) },
    user: { findUnique: (...a: unknown[]) => userFindUnique(...a) },
    organization: { findUnique: (...a: unknown[]) => organizationFindUnique(...a) },
    company: { upsert: (...a: unknown[]) => companyUpsert(...a) },
    contact: {
      findFirst: (...a: unknown[]) => contactFindFirst(...a),
      create: (...a: unknown[]) => contactCreate(...a),
    },
    lead: {
      findFirst: async () => null,
      create: (...a: unknown[]) => leadCreate(...a),
      update: async () => ({ id: 'lead-1' }),
    },
    activity: {
      findMany: (...a: unknown[]) => activityFindMany(...a),
      create: (...a: unknown[]) => activityCreate(...a),
      update: vi.fn(),
    },
    cadenceRun: {
      findFirst: (...a: unknown[]) => cadenceRunFindFirst(...a),
      findMany: (...a: unknown[]) => cadenceRunFindMany(...a),
      update: (...a: unknown[]) => cadenceRunUpdate(...a),
    },
    cadenceCalendarEvent: { create: (...a: unknown[]) => cadenceCalendarEventCreate(...a) },
  },
}));

vi.mock('../../../../src/config/env.js', () => ({ env: {} }));
vi.mock('../../../../src/lib/email/mailer.js', () => ({
  sendEmail: vi.fn(),
  MailerNotConfiguredError: class MailerNotConfiguredError extends Error {},
}));

import { publicBookingRouter } from '../../../../src/features/calendar/routes/booking.routes';
import { errorHandler } from '../../../../src/shared/middlewares/errorHandler';

const app = express();
app.use(express.json());
app.use('/public-book', publicBookingRouter);
app.use(errorHandler);

function futureWeekday(): string {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

beforeEach(() => {
  vi.clearAllMocks();
  publicBookingLinkFindUnique.mockResolvedValue({
    id: 'link-1',
    slug: 'joao-vendas',
    title: 'Reunião com João',
    description: null,
    durationMin: 30,
    userId: 'user-1',
    organizationId: 'org-1',
    active: true,
  });
  userFindUnique.mockResolvedValue({
    name: 'João Vendedor',
    email: 'joao@birthhub360.com',
    image: null,
    role: 'CLOSER',
  });
  organizationFindUnique.mockResolvedValue({ name: 'Birth Hub 360' });
  companyUpsert.mockResolvedValue({ id: 'company-1' });
  contactFindFirst.mockResolvedValue(null);
  contactCreate.mockResolvedValue({ id: 'contact-1' });
  leadCreate.mockResolvedValue({ id: 'lead-1' });
  activityFindMany.mockResolvedValue([]);
  activityCreate.mockResolvedValue({ id: 'activity-1', observations: '' });
  cadenceRunFindFirst.mockResolvedValue(null);
  cadenceRunFindMany.mockResolvedValue([]);
  cadenceRunUpdate.mockResolvedValue({});
  cadenceCalendarEventCreate.mockResolvedValue({ id: 'event-1' });
});

async function book() {
  return request(app)
    .post('/public-book/joao-vendas')
    .send({
      name: 'Maria Silva',
      email: 'maria@empresa.com.br',
      phone: '11999998888',
      date: futureWeekday(),
      time: '09:00',
    });
}

describe('FIX-AGENDA-67 booking encerra todos os runs ativos casados', () => {
  it('dois runs ativos da mesma pessoa encerram os dois, um evento por run', async () => {
    cadenceRunFindMany.mockResolvedValue([
      { id: 'run-1', leadId: 'lead-1' },
      { id: 'run-2', leadId: 'lead-9' },
    ]);
    const res = await book();
    expect(res.status).toBe(201);
    expect(cadenceRunUpdate).toHaveBeenCalledTimes(2);
    expect(cadenceRunUpdate.mock.calls.map((c) => c[0].where.id)).toEqual(['run-1', 'run-2']);
    for (const call of cadenceRunUpdate.mock.calls) {
      expect(call[0].where.organizationId).toBe('org-1');
      expect(call[0].data.status).toBe('Completed');
      expect(call[0].data.stopReason).toBe('LeadReply');
    }
    expect(cadenceCalendarEventCreate).toHaveBeenCalledTimes(2);
    expect(cadenceCalendarEventCreate.mock.calls.map((c) => c[0].data.cadenceRunId)).toEqual([
      'run-1',
      'run-2',
    ]);
    expect(cadenceCalendarEventCreate.mock.calls.map((c) => c[0].data.leadId)).toEqual([
      'lead-1',
      'lead-9',
    ]);
  });

  it('busca escopada ao tenant e só runs ativos, com e-mail/telefone casados', async () => {
    const res = await book();
    expect(res.status).toBe(201);
    expect(cadenceRunFindMany).toHaveBeenCalledTimes(1);
    const where = cadenceRunFindMany.mock.calls[0][0].where;
    expect(where.organizationId).toBe('org-1');
    expect(where.status).toBe('Active');
    expect(where.OR).toContainEqual({ leadId: 'lead-1' });
    expect(where.OR).toContainEqual({
      lead: { contact: { email: { equals: 'maria@empresa.com.br', mode: 'insensitive' } } },
    });
  });

  it('nenhum run ativo: nenhum evento nem update, agendamento segue 201', async () => {
    const res = await book();
    expect(res.status).toBe(201);
    expect(cadenceCalendarEventCreate).not.toHaveBeenCalled();
    expect(cadenceRunUpdate).not.toHaveBeenCalled();
  });

  it('falha ao encerrar um run não derruba o agendamento nem os demais', async () => {
    cadenceRunFindMany.mockResolvedValue([
      { id: 'run-1', leadId: 'lead-1' },
      { id: 'run-2', leadId: 'lead-9' },
    ]);
    cadenceCalendarEventCreate
      .mockRejectedValueOnce(new Error('falha no evento'))
      .mockResolvedValue({ id: 'event-2' });
    const res = await book();
    expect(res.status).toBe(201);
    expect(cadenceRunUpdate).toHaveBeenCalledTimes(1);
    expect(cadenceRunUpdate.mock.calls[0][0].where.id).toBe('run-2');
  });
});
