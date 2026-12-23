import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * FIX-AGENDA-62 — slug de booking é gravado só em minúsculas (regex da
 * criação), mas caixa alta de cópia/digitação (`Joao-Vendas`, fullwidth
 * maiúsculo) não casava no lookup público nem na criação (404/400 falsos);
 * e `?date=` repetido (array) era ignorado em silêncio, devolvendo a grade
 * padrão como se fosse disponibilidade real do dia pedido.
 */

const publicBookingLinkFindUnique = vi.fn();
const userFindUnique = vi.fn();
const organizationFindUnique = vi.fn();
const activityFindMany = vi.fn();

vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: {
    publicBookingLink: { findUnique: (...a: unknown[]) => publicBookingLinkFindUnique(...a) },
    user: { findUnique: (...a: unknown[]) => userFindUnique(...a) },
    organization: { findUnique: (...a: unknown[]) => organizationFindUnique(...a) },
    activity: { findMany: (...a: unknown[]) => activityFindMany(...a) },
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
  activityFindMany.mockResolvedValue([]);
});

describe('FIX-AGENDA-62 slug caixa / date repetido', () => {
  it('slug com caixa alta casa o link gravado em minúsculas', async () => {
    const res = await request(app).get('/public-book/Joao-VENDAS');
    expect(res.status).toBe(200);
    expect(publicBookingLinkFindUnique).toHaveBeenCalledWith({ where: { slug: 'joao-vendas' } });
  });

  it('slug fullwidth maiúsculo com invisível casa o link limpo', async () => {
    const res = await request(app).get(
      `/public-book/${encodeURIComponent('ＪＯＡＯ-ＶＥＮＤＡＳ​')}`,
    );
    expect(res.status).toBe(200);
    expect(publicBookingLinkFindUnique).toHaveBeenCalledWith({ where: { slug: 'joao-vendas' } });
  });

  it('?date= repetido é 400 visível, não grade padrão silenciosa', async () => {
    const res = await request(app).get(
      '/public-book/joao-vendas?date=2027-01-04&date=2027-01-05',
    );
    expect(res.status).toBe(400);
  });

  it('?date= único válido segue devolvendo slots do dia', async () => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
    const pad = (n: number) => String(n).padStart(2, '0');
    const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const res = await request(app).get(`/public-book/joao-vendas?date=${date}`);
    expect(res.status).toBe(200);
    expect(res.body.data.date).toBe(date);
    expect(res.body.data.availableSlots).toContain('09:00');
  });
});
