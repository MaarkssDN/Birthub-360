import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * FIX-AGENDA-61 — schema do link de booking no servidor: slug/title já
 * limpavam artefato de cópia (FIX-AGENDA-49), mas `durationMin`/`active`
 * seguiam crus — duração textual fullwidth e ativo textual em variante
 * viravam 400 falso, e só-invisível não pode virar default silencioso.
 */

const publicBookingLinkFindUnique = vi.fn();
const publicBookingLinkCreate = vi.fn();
const publicBookingLinkFindFirst = vi.fn();
const publicBookingLinkUpdateMany = vi.fn();

vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: {
    publicBookingLink: {
      findUnique: (...a: unknown[]) => publicBookingLinkFindUnique(...a),
      create: (...a: unknown[]) => publicBookingLinkCreate(...a),
      findFirst: (...a: unknown[]) => publicBookingLinkFindFirst(...a),
      updateMany: (...a: unknown[]) => publicBookingLinkUpdateMany(...a),
    },
  },
}));

vi.mock('../../../../src/config/env.js', () => ({ env: {} }));
vi.mock('../../../../src/lib/email/mailer.js', () => ({
  sendEmail: vi.fn(),
  MailerNotConfiguredError: class MailerNotConfiguredError extends Error {},
}));
vi.mock('../../../../src/shared/middlewares/authenticateToken.js', () => ({
  authenticateToken: (req: { user?: unknown }, _res: unknown, next: () => void) => {
    req.user = { id: 'user-1', organizationId: 'org-1', role: 'CLOSER' };
    next();
  },
}));
vi.mock('../../../../src/shared/middlewares/authorization.js', () => ({
  requireTenant: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import { privateBookingRouter } from '../../../../src/features/calendar/routes/booking.routes';
import { errorHandler } from '../../../../src/shared/middlewares/errorHandler';

const app = express();
app.use(express.json());
app.use('/booking-links', privateBookingRouter);
app.use(errorHandler);

beforeEach(() => {
  vi.clearAllMocks();
  publicBookingLinkFindUnique.mockResolvedValue(null);
  publicBookingLinkCreate.mockImplementation(async ({ data }: { data: unknown }) => ({
    id: 'link-1',
    ...(data as Record<string, unknown>),
  }));
  publicBookingLinkFindFirst.mockResolvedValue({
    id: 'link-1',
    userId: 'user-1',
    organizationId: 'org-1',
    active: true,
  });
  publicBookingLinkUpdateMany.mockResolvedValue({ count: 1 });
});

describe('FIX-AGENDA-61 schema link booking cópia', () => {
  it('durationMin/active textuais em variante criam o link limpos', async () => {
    const res = await request(app)
      .post('/booking-links')
      .send({ slug: 'demo', title: 'Demo', durationMin: '４５​', active: 'ｆａｌｓｅ' });
    expect(res.status).toBe(201);
    expect(publicBookingLinkCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ durationMin: 45, active: false }),
    });
  });

  it('PATCH active textual em variante desativa, nunca truthy', async () => {
    const res = await request(app).patch('/booking-links/link-1').send({ active: '﻿false' });
    expect(res.status).toBe(200);
    expect(publicBookingLinkUpdateMany).toHaveBeenCalledWith({
      where: { id: 'link-1', organizationId: 'org-1', userId: 'user-1' },
      data: { active: false },
    });
  });

  it('só-invisível/fora da faixa rejeita sem criar nem atualizar', async () => {
    for (const body of [
      { slug: 'demo', title: 'Demo', durationMin: '​' },
      { slug: 'demo', title: 'Demo', durationMin: '９９９' },
      { slug: 'demo', title: 'Demo', active: '​' },
      { slug: 'demo', title: 'Demo', active: 'sim' },
    ]) {
      const res = await request(app).post('/booking-links').send(body);
      expect(res.status).toBe(400);
    }
    const patch = await request(app).patch('/booking-links/link-1').send({ active: '­' });
    expect(patch.status).toBe(400);
    expect(publicBookingLinkCreate).not.toHaveBeenCalled();
    expect(publicBookingLinkUpdateMany).not.toHaveBeenCalled();
  });

  it('ausente mantém defaults documentados', async () => {
    const res = await request(app).post('/booking-links').send({ slug: 'demo', title: 'Demo' });
    expect(res.status).toBe(201);
    expect(publicBookingLinkCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ durationMin: 30, active: true }),
    });
  });
});
