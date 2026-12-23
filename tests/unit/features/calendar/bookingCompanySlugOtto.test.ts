import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * FIX-AGENDA-64 — o id determinístico da Company automática do booking
 * público só fazia lowercase + espaços→hífen: "Açaí & Filhos! LTDA" e
 * "acai filhos ltda" geravam ids diferentes e a mesma empresa duplicava
 * a cada agendamento (contato/lead partidos entre duas Companies);
 * nome só-pontuação gerava id vazio/genérico que colidia entre clientes.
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

function upsertId(): string {
  return companyUpsert.mock.calls[0][0].where.id;
}

describe('FIX-AGENDA-64 slug canônico da Company automática', () => {
  it('acento/pontuação/caixa casam o mesmo id determinístico', async () => {
    const res = await book({ company: 'Açaí & Filhos!  LTDA' });
    expect(res.status).toBe(201);
    expect(upsertId()).toBe('auto-org-1-acai-filhos-ltda');
    // Nome exibido/gravado preserva a grafia informada.
    expect(companyUpsert.mock.calls[0][0].create.legalName).toBe('Açaí & Filhos!  LTDA');
  });

  it('grafia sem acento da mesma empresa reutiliza o mesmo id (sem duplicar)', async () => {
    const res = await book({ company: 'acai filhos ltda' });
    expect(res.status).toBe(201);
    expect(upsertId()).toBe('auto-org-1-acai-filhos-ltda');
  });

  it('empresa só-pontuação cai no nome da pessoa, sem id genérico', async () => {
    const res = await book({ company: '!!!', name: 'José Ávila' });
    expect(res.status).toBe(201);
    expect(upsertId()).toBe('auto-org-1-jose-avila');
  });

  it('nome só-pontuação cai no e-mail, sem colidir entre clientes', async () => {
    const res = await book({ name: '!!', email: 'cliente.um@empresa.com.br' });
    expect(res.status).toBe(201);
    expect(upsertId()).toBe('auto-org-1-cliente-um-empresa-com-br');
  });
});
