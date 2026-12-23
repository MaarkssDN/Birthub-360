import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * FIX-AGENDA-65 — a Company automática já deduplicava (FIX-AGENDA-64), mas o
 * Contact era criado incondicionalmente a cada agendamento público: a mesma
 * pessoa agendando de novo (ou com e-mail em caixa/fullwidth de cópia)
 * duplicava o contato e o histórico partia entre cadastros. Identidade do
 * contato é o e-mail canônico (limpo, minúsculas) dentro do tenant: existe,
 * reutiliza; não existe, cria já na forma canônica.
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
      update: (...a: unknown[]) => activityUpdate(...a),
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
});

async function book(body: Record<string, string>) {
  return request(app)
    .post('/public-book/joao-vendas')
    .send({
      name: 'Maria Silva',
      email: 'maria@empresa.com.br',
      phone: '11999998888',
      date: futureWeekday(),
      time: '09:00',
      ...body,
    });
}

describe('FIX-AGENDA-65 reuso do contato por e-mail canônico', () => {
  it('contato existente no tenant é reutilizado, sem duplicar', async () => {
    contactFindFirst.mockResolvedValue({ id: 'contact-existente' });
    const res = await book({});
    expect(res.status).toBe(201);
    expect(contactCreate).not.toHaveBeenCalled();
    expect(leadCreate.mock.calls[0][0].data.contactId).toBe('contact-existente');
    // Busca escopada ao tenant do link, por e-mail sem caixa.
    const where = contactFindFirst.mock.calls[0][0].where;
    expect(where.organizationId).toBe('org-1');
    expect(where.email).toEqual({ equals: 'maria@empresa.com.br', mode: 'insensitive' });
  });

  it('e-mail em caixa alta/fullwidth de cópia casa o contato e grava canônico', async () => {
    const res = await book({ email: 'ＭＡＲＩＡ＠EMPRESA.COM.BR' });
    expect(res.status).toBe(201);
    expect(contactFindFirst.mock.calls[0][0].where.email).toEqual({
      equals: 'maria@empresa.com.br',
      mode: 'insensitive',
    });
    expect(contactCreate.mock.calls[0][0].data.email).toBe('maria@empresa.com.br');
  });

  it('sem contato prévio cria um novo vinculado à company automática', async () => {
    const res = await book({});
    expect(res.status).toBe(201);
    expect(contactCreate).toHaveBeenCalledTimes(1);
    expect(contactCreate.mock.calls[0][0].data.companyId).toBe('company-1');
    expect(leadCreate.mock.calls[0][0].data.contactId).toBe('contact-1');
  });

  it('falha na busca de reuso não derruba o agendamento: cria e segue', async () => {
    contactFindFirst.mockRejectedValue(new Error('db indisponível'));
    const res = await book({});
    expect(res.status).toBe(201);
    expect(contactCreate).toHaveBeenCalledTimes(1);
    expect(leadCreate.mock.calls[0][0].data.contactId).toBe('contact-1');
  });
});
