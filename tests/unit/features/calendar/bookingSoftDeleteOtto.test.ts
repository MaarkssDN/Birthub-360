import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * FIX-AGENDA-68 — o reuso do contato (FIX-AGENDA-65) buscava por e-mail sem
 * filtrar soft-delete: contato excluído era reutilizado e o lead novo nascia
 * vinculado a um cadastro invisível. A Company automática determinística
 * (FIX-AGENDA-64) idem: `upsert` com `update: {}` mantinha `deletedAt` e o
 * agendamento novo apontava para empresa excluída. Contato excluído não
 * reutiliza (cria novo); company automática revive no agendamento novo.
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
      findFirst: async () => null,
      create: (...a: unknown[]) => leadCreate(...a),
      update: async () => ({ id: 'lead-1' }),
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
  contactFindFirst.mockResolvedValue(null);
  contactCreate.mockResolvedValue({ id: 'contact-novo' });
  leadCreate.mockResolvedValue({ id: 'lead-1' });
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

describe('FIX-AGENDA-68 soft-delete no agendamento público', () => {
  it('busca de reuso do contato filtra excluídos', async () => {
    const res = await book();
    expect(res.status).toBe(201);
    expect(contactFindFirst.mock.calls[0][0].where.deletedAt).toBeNull();
  });

  it('company automática revive se estava excluída', async () => {
    const res = await book();
    expect(res.status).toBe(201);
    expect(companyUpsert.mock.calls[0][0].update).toEqual({ deletedAt: null });
  });

  it('contato vivo existente segue reutilizado', async () => {
    contactFindFirst.mockResolvedValue({ id: 'contact-vivo' });
    const res = await book();
    expect(res.status).toBe(201);
    expect(contactCreate).not.toHaveBeenCalled();
    expect(leadCreate.mock.calls[0][0].data.contactId).toBe('contact-vivo');
  });
});
