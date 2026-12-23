import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * FIX-AGENDA-49 — booking público com artefato de cópia (fullwidth/invisível):
 * slug/data/corpo crus viravam 404/400 falsos ou gravavam incasável, e o
 * conflito de horário era cego a owner/status/time legados na variante
 * (duplo agendamento ou slot bloqueado por atividade cancelada).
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
const activityUpdate = vi.fn();
const cadenceRunFindMany = vi.fn();
const cadenceRunFindFirst = vi.fn();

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
    contact: { create: (...a: unknown[]) => contactCreate(...a) },
    lead: { create: (...a: unknown[]) => leadCreate(...a) },
    activity: {
      findMany: (...a: unknown[]) => activityFindMany(...a),
      create: (...a: unknown[]) => activityCreate(...a),
      update: (...a: unknown[]) => activityUpdate(...a),
    },
    cadenceRun: { findMany: (...a: unknown[]) => cadenceRunFindMany(...a), update: vi.fn() },
    cadenceRun: { findFirst: (...a: unknown[]) => cadenceRunFindFirst(...a), update: vi.fn() },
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
const fullwidth = (s: string) =>
  s.replace(/[!-~]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).replace(/ /g, '　');

const LINK = {
  id: 'link-1',
  slug: 'joao-vendas',
  title: 'Reunião com João',
  description: null,
  durationMin: 30,
  userId: 'user-1',
  organizationId: 'org-1',
  active: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  publicBookingLinkFindUnique.mockResolvedValue(LINK);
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
  cadenceRunFindMany.mockResolvedValue([]);
  cadenceRunFindFirst.mockResolvedValue(null);
});

describe('FIX-AGENDA-49 booking público cópia', () => {
  it('slug e ?date= em variante casam o link e o dia limpos', async () => {
    const date = futureWeekday();
    const res = await request(app).get(
      `/public-book/${encodeURIComponent(`${fullwidth('joao-vendas')}​`)}?date=${encodeURIComponent(fullwidth(date))}`,
    );
    expect(res.status).toBe(200);
    expect(publicBookingLinkFindUnique).toHaveBeenCalledWith({ where: { slug: 'joao-vendas' } });
    expect(res.body.data.date).toBe(date);
    expect(res.body.data.availableSlots).toContain('09:00');
  });

  it('corpo em variante agenda e grava contato/lead/atividade limpos', async () => {
    const date = futureWeekday();
    const res = await request(app)
      .post(`/public-book/${encodeURIComponent(fullwidth('joao-vendas'))}`)
      .send({
        name: `${fullwidth('Maria')}​ Silva`,
        email: fullwidth('Maria@Empresa.com.br'),
        phone: fullwidth('(11) 99999-8888'),
        company: `${fullwidth('Empresa')}​ X`,
        date: fullwidth(date),
        time: fullwidth('09:00'),
        notes: '​',
      });
    expect(res.status).toBe(201);
    expect(contactCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: 'Maria Silva',
          // FIX-AGENDA-65: e-mail grava na forma canônica em minúsculas.
          email: 'maria@empresa.com.br',
          // FIX-AGENDA-66: telefone grava na forma canônica (só dígitos).
          phone: '11999998888',
          email: 'Maria@Empresa.com.br',
          phone: '(11) 99999-8888',
        }),
      }),
    );
    expect(activityCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ owner: 'João Vendedor', time: '09:00' }),
      }),
    );
    expect(res.body.data.date).toBe(date);
    expect(res.body.data.time).toBe('09:00');
  });

  it('nome só-invisível é 400 visível sem criar nada', async () => {
    const res = await request(app).post('/public-book/joao-vendas').send({
      name: '​﻿',
      email: 'maria@empresa.com.br',
      phone: '11999998888',
      date: futureWeekday(),
      time: '09:00',
    });
    expect(res.status).toBe(400);
    expect(contactCreate).not.toHaveBeenCalled();
    expect(activityCreate).not.toHaveBeenCalled();
  });

  it('atividade legada owner/status/time em variante bloqueia o slot (sem duplo agendamento)', async () => {
    const date = futureWeekday();
    activityFindMany.mockResolvedValue([
      {
        date: new Date(`${date}T12:00:00.000Z`),
        time: fullwidth('09:00'),
        owner: `${fullwidth('João Vendedor')}​`,
        status: fullwidth('Pendente'),
      },
    ]);
    const res = await request(app).post('/public-book/joao-vendas').send({
      name: 'Maria Silva',
      email: 'maria@empresa.com.br',
      phone: '11999998888',
      date,
      time: '09:00',
    });
    expect(res.status).toBe(409);
    expect(activityCreate).not.toHaveBeenCalled();
  });

  it('atividade cancelada em variante não bloqueia o slot', async () => {
    const date = futureWeekday();
    activityFindMany.mockResolvedValue([
      {
        date: new Date(`${date}T12:00:00.000Z`),
        time: '09:00',
        owner: 'João Vendedor',
        status: `${fullwidth('Cancelada')}​`,
      },
    ]);
    const res = await request(app).post('/public-book/joao-vendas').send({
      name: 'Maria Silva',
      email: 'maria@empresa.com.br',
      phone: '11999998888',
      date,
      time: '09:00',
    });
    expect(res.status).toBe(201);
  });
});
