// FIX-AUTH-23 (Nera 96): unitário das rotas de sessões de /api/auth-extra.
// O painel já era testado; as rotas não. Autenticação/tenant reais
// (authenticateToken + requireTenant) são do mount em src/bootstrap/routes.ts
// e ficam fora daqui — o middleware abaixo só injeta o usuário autenticado.
import express, { type NextFunction, type Request, type Response } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { findMany, deleteMany, getSession } = vi.hoisted(() => ({
  findMany: vi.fn(),
  deleteMany: vi.fn(),
  getSession: vi.fn(),
}));

vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: { session: { findMany, deleteMany } },
}));
vi.mock('../../../../src/lib/auth.js', () => ({
  auth: { api: { getSession } },
}));
vi.mock('../../../../src/lib/email/mailer.js', () => ({
  MailerNotConfiguredError: class MailerNotConfiguredError extends Error {},
  sendEmail: vi.fn(),
}));

import { authExtraRoutes } from '../../../../src/features/auth/routes/auth-extra.routes.js';

const USER = { id: 'user-1', email: 'user@empresa.com.br' };
const NOW = new Date('2026-12-18T12:00:00Z');
const LATER = new Date('2026-12-25T12:00:00Z');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { user: typeof USER }).user = USER;
    next();
  });
  app.use('/api/auth-extra', authExtraRoutes);
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(500).json({ success: false, error: err.message });
  });
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  getSession.mockResolvedValue({ session: { id: 'sess-atual' } });
});

describe('auth-extra — GET /sessions', () => {
  it('lista só as sessões vivas do próprio usuário, sem token, marcando a atual', async () => {
    findMany.mockResolvedValue([
      { id: 'sess-atual', userAgent: 'Chrome', ipAddress: '10.0.0.1', createdAt: NOW, expiresAt: LATER, token: 'segredo-1' },
      { id: 'sess-outra', userAgent: null, ipAddress: null, createdAt: NOW, expiresAt: LATER, token: 'segredo-2' },
    ]);

    const res = await request(buildApp()).get('/api/auth-extra/sessions');

    expect(res.status).toBe(200);
    expect(findMany).toHaveBeenCalledWith({
      where: { userId: USER.id, expiresAt: { gt: expect.any(Date) } },
      orderBy: { createdAt: 'desc' },
    });
    expect(res.body.sessions).toHaveLength(2);
    expect(res.body.sessions[0]).toMatchObject({ id: 'sess-atual', current: true });
    expect(res.body.sessions[1]).toMatchObject({ id: 'sess-outra', current: false, userAgent: null });
    expect(JSON.stringify(res.body)).not.toContain('segredo');
    expect(JSON.stringify(res.body)).not.toContain('token');
  });

  it('erro do banco vai para o handler de erro, sem vazar lista parcial', async () => {
    findMany.mockRejectedValue(new Error('db fora'));
    const res = await request(buildApp()).get('/api/auth-extra/sessions');
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
  });

  // FIX-AUTH-47: sem identificar a sessão atual a lista não sai — marcar
  // `current` errado induziria o usuário a revogar a própria sessão.
  it('falha ao identificar a sessão atual vai para o handler de erro, sem lista', async () => {
    findMany.mockResolvedValue([
      { id: 'sess-atual', userAgent: 'Chrome', ipAddress: null, createdAt: NOW, expiresAt: LATER },
    ]);
    getSession.mockRejectedValue(new Error('sessão indisponível'));
    const res = await request(buildApp()).get('/api/auth-extra/sessions');
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect(res.body.sessions).toBeUndefined();
  });
});

describe('auth-extra — DELETE /sessions/:id', () => {
  it('recusa encerrar a sessão atual com 409 e não apaga nada', async () => {
    const res = await request(buildApp()).delete('/api/auth-extra/sessions/sess-atual');
    expect(res.status).toBe(409);
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('revoga outra sessão do próprio usuário filtrando id + userId', async () => {
    deleteMany.mockResolvedValue({ count: 1 });
    const res = await request(buildApp()).delete('/api/auth-extra/sessions/sess-outra');
    expect(res.status).toBe(200);
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: 'sess-outra', userId: USER.id } });
  });

  it('sessão de outro usuário ou inexistente responde 404 (posse no filtro)', async () => {
    deleteMany.mockResolvedValue({ count: 0 });
    const res = await request(buildApp()).delete('/api/auth-extra/sessions/sess-alheia');
    expect(res.status).toBe(404);
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: 'sess-alheia', userId: USER.id } });
  });

  // FIX-AUTH-47: sem confirmar qual é a sessão atual, apagar seria
  // fail-open — a alvo pode ser a atual. Erro sobe e nada é apagado.
  it('falha ao identificar a sessão atual não apaga nada (fail-closed)', async () => {
    getSession.mockRejectedValue(new Error('sessão indisponível'));
    const res = await request(buildApp()).delete('/api/auth-extra/sessions/sess-outra');
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('erro do banco ao apagar vai para o handler de erro, sem sucesso falso', async () => {
    deleteMany.mockRejectedValue(new Error('db fora'));
    const res = await request(buildApp()).delete('/api/auth-extra/sessions/sess-outra');
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
  });
});

describe('auth-extra — POST /sessions/revoke-others', () => {
  it('revoga todas menos a atual e devolve a contagem', async () => {
    deleteMany.mockResolvedValue({ count: 3 });
    const res = await request(buildApp()).post('/api/auth-extra/sessions/revoke-others');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, revoked: 3 });
    expect(deleteMany).toHaveBeenCalledWith({
      where: { userId: USER.id, id: { not: 'sess-atual' } },
    });
  });

  it('sem identificar a sessão atual responde 409 e não apaga nada', async () => {
    getSession.mockResolvedValue(null);
    const res = await request(buildApp()).post('/api/auth-extra/sessions/revoke-others');
    expect(res.status).toBe(409);
    expect(deleteMany).not.toHaveBeenCalled();
  });

  // FIX-AUTH-47: erro ao identificar a atual não pode virar revogação
  // em massa nem sucesso — sobe para o handler e nada é apagado.
  it('falha ao identificar a sessão atual não apaga nada (fail-closed)', async () => {
    getSession.mockRejectedValue(new Error('sessão indisponível'));
    const res = await request(buildApp()).post('/api/auth-extra/sessions/revoke-others');
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('erro do banco ao revogar vai para o handler de erro, sem contagem falsa', async () => {
    deleteMany.mockRejectedValue(new Error('db fora'));
    const res = await request(buildApp()).post('/api/auth-extra/sessions/revoke-others');
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect(res.body.revoked).toBeUndefined();
  });
});
