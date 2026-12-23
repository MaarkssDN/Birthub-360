import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * FIX-AGENDA-66 — residual da FIX-AGENDA-65: o telefone do booking público
 * gravava como informado e o encerramento de cadência casava a grafia crua.
 * "(11) 99999-8888", "+55 11 99999-8888" e "11999998888" são o mesmo número,
 * mas nunca casavam entre si — a cadência seguia tocando quem já agendou.
 * Telefone casa e grava na forma canônica (dígitos, sem DDI 55) e a busca de
 * cadência cobre as grafias legadas comuns. Só pontuação não é telefone.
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
  cadenceRunFindMany.mockResolvedValue([]);
});

async function book(phone: string) {
  return request(app)
    .post('/public-book/joao-vendas')
    .send({
      name: 'Maria Silva',
      email: 'maria@empresa.com.br',
      phone,
      date: futureWeekday(),
      time: '09:00',
    });
}

describe('FIX-AGENDA-66 telefone canônico do booking público', () => {
  it('formatado com DDI grava só dígitos sem 55 no contato e no lead', async () => {
    const res = await book('+55 (11) 99999-8888');
    expect(res.status).toBe(201);
    expect(contactCreate.mock.calls[0][0].data.phone).toBe('11999998888');
    expect(companyUpsert.mock.calls[0][0].create.phones).toEqual(['11999998888']);
  });

  it('busca de cadência cobre as grafias legadas do mesmo número', async () => {
    const res = await book('11999998888');
    expect(res.status).toBe(201);
    const or = cadenceRunFindMany.mock.calls[0][0].where.OR;
    const phones = or.flatMap((c: any) =>
      c.lead?.contact?.phone ? [c.lead.contact.phone] : [],
    );
    const whatsapps = or.flatMap((c: any) =>
      c.lead?.contact?.whatsapp ? [c.lead.contact.whatsapp] : [],
    );
    for (const variant of ['11999998888', '5511999998888', '+5511999998888', '(11) 99999-8888']) {
      expect(phones).toContain(variant);
      expect(whatsapps).toContain(variant);
    }
  });

  it('fullwidth de cópia casa a forma canônica', async () => {
    const res = await book('（１１） ９９９９９-８８８８');
    expect(res.status).toBe(201);
    expect(contactCreate.mock.calls[0][0].data.phone).toBe('11999998888');
  });

  it('só pontuação ou curto demais não é telefone: 400 sem criar nada', async () => {
    for (const phone of ['--------', '(11) 123', 'abcdefghij']) {
      const res = await book(phone);
      expect(res.status).toBe(400);
    }
    expect(contactCreate).not.toHaveBeenCalled();
    expect(leadCreate).not.toHaveBeenCalled();
  });
});
