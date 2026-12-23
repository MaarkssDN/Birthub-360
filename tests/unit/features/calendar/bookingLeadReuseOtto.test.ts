import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * FIX-AGENDA-69 — a Company automática deduplicava (FIX-AGENDA-64) e o
 * Contact reutilizava por e-mail canônico (FIX-AGENDA-65), mas o Lead era
 * criado a cada agendamento: a mesma pessoa agendando de novo (remarcar,
 * segunda reunião com o mesmo vendedor) duplicava o cadastro e partia o
 * histórico/atividades entre leads gêmeos. Lead vivo do mesmo contato,
 * dono e empresa, ainda em `Reuniao_Agendada`, é reutilizado; sem ele,
 * cria — nos dois casos `nextAction` aponta para a reunião marcada.
 */

const publicBookingLinkFindUnique = vi.fn();
const userFindUnique = vi.fn();
const organizationFindUnique = vi.fn();
const companyUpsert = vi.fn();
const contactFindFirst = vi.fn();
const contactCreate = vi.fn();
const leadFindFirst = vi.fn();
const leadCreate = vi.fn();
const leadUpdate = vi.fn();
const activityFindMany = vi.fn();
const activityCreate = vi.fn();
const cadenceRunFindMany = vi.fn();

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
      findFirst: (...a: unknown[]) => leadFindFirst(...a),
      create: (...a: unknown[]) => leadCreate(...a),
      update: (...a: unknown[]) => leadUpdate(...a),
    },
    activity: {
      findMany: (...a: unknown[]) => activityFindMany(...a),
      create: (...a: unknown[]) => activityCreate(...a),
      update: vi.fn(),
    },
    cadenceRun: { findMany: (...a: unknown[]) => cadenceRunFindMany(...a), update: vi.fn() },
    cadenceCalendarEvent: { create: vi.fn() },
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
  contactFindFirst.mockResolvedValue({ id: 'contact-1' });
  contactCreate.mockResolvedValue({ id: 'contact-novo' });
  leadFindFirst.mockResolvedValue(null);
  leadCreate.mockResolvedValue({ id: 'lead-novo' });
  leadUpdate.mockResolvedValue({ id: 'lead-existente' });
  activityFindMany.mockResolvedValue([]);
  activityCreate.mockResolvedValue({ id: 'activity-1', observations: '' });
  cadenceRunFindMany.mockResolvedValue([]);
});

async function book() {
  return request(app).post('/public-book/joao-vendas').send({
    name: 'Maria Silva',
    email: 'maria@empresa.com.br',
    phone: '11999998888',
    date: futureWeekday(),
    time: '09:00',
  });
}

describe('FIX-AGENDA-69 reuso de lead no agendamento público', () => {
  it('lead vivo do mesmo contato/dono/empresa em Reuniao_Agendada é reutilizado', async () => {
    leadFindFirst.mockResolvedValue({ id: 'lead-existente' });
    const res = await book();
    expect(res.status).toBe(201);
    expect(leadFindFirst.mock.calls[0][0].where).toEqual({
      organizationId: 'org-1',
      contactId: 'contact-1',
      companyId: 'company-1',
      owner: 'user-1',
      status: 'Reuniao_Agendada',
      deletedAt: null,
    });
    expect(leadCreate).not.toHaveBeenCalled();
    expect(res.body.data.leadId).toBe('lead-existente');
    expect(activityCreate.mock.calls[0][0].data.leadId).toBe('lead-existente');
  });

  it('reuso atualiza nextAction para a reunião marcada', async () => {
    leadFindFirst.mockResolvedValue({ id: 'lead-existente' });
    const res = await book();
    expect(res.status).toBe(201);
    const update = leadUpdate.mock.calls[0][0];
    expect(update.where).toEqual({ id: 'lead-existente', organizationId: 'org-1' });
    expect(update.data.nextAction).toBeInstanceOf(Date);
    expect(update.data.nextAction.getTime()).toBeGreaterThan(Date.now());
  });

  it('sem lead reutilizável cria um novo já com nextAction', async () => {
    const res = await book();
    expect(res.status).toBe(201);
    expect(leadCreate).toHaveBeenCalledTimes(1);
    expect(leadCreate.mock.calls[0][0].data.nextAction).toBeInstanceOf(Date);
    expect(res.body.data.leadId).toBe('lead-novo');
  });

  it('sem contato (criação falhou) não busca lead e cria como antes', async () => {
    contactFindFirst.mockResolvedValue(null);
    contactCreate.mockRejectedValue(new Error('falha contato'));
    const res = await book();
    expect(res.status).toBe(201);
    expect(leadFindFirst).not.toHaveBeenCalled();
    expect(leadCreate.mock.calls[0][0].data.contactId).toBeUndefined();
  });
});
