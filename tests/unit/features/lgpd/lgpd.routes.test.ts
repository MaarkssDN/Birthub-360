import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { errorHandler } from '@/shared/middlewares/errorHandler';

// lgpd.routes.ts: organizationId precisa vir exclusivamente de req.user (populado por
// authenticateToken a partir da sessão) — nunca de um header `x-organization-id` controlado pelo
// cliente. Antes desta correção, `req.user?.organizationId || req.headers['x-organization-id']`
// permitia que qualquer requisição forjasse esse header e apagasse/exportasse dados de OUTRO
// tenant. Também cobre o guard de RBAC: tanto a exclusão irreversível de titular (Art. 18) quanto
// a exportação/portabilidade (Art. 18 V) exigem ADMIN/GESTOR — a exportação devolve o PII
// completo do titular (nome, e-mail, telefone, WhatsApp, LinkedIn), então merece a mesma trava.

const eraseContact = vi.fn();
const exportContactData = vi.fn();
const checkOptOut = vi.fn();
const recordOptOut = vi.fn();
vi.mock('@/features/lgpd/lgpd.service.js', () => ({
  lgpdService: {
    eraseContact: (...args: unknown[]) => eraseContact(...args),
    exportContactData: (...args: unknown[]) => exportContactData(...args),
    checkOptOut: (...args: unknown[]) => checkOptOut(...args),
    recordOptOut: (...args: unknown[]) => recordOptOut(...args),
  },
}));

const auditLog = vi.fn().mockResolvedValue(undefined);
vi.mock('@/lib/audit/audit.service.js', () => ({
  AuditService: { log: (...args: unknown[]) => auditLog(...args) },
}));

const auditLogFindMany = vi.fn();
vi.mock('@/lib/prisma.js', () => ({
  prisma: { auditLog: { findMany: (...args: unknown[]) => auditLogFindMany(...args) } },
}));

const { lgpdRouter } = await import('@/features/lgpd/lgpd.routes.js');

function buildApp(user: { id: string; organizationId: string; role: string } | null) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (user) (req as any).user = user;
    next();
  });
  app.use('/api/lgpd', lgpdRouter);
  app.use(errorHandler);
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  eraseContact.mockResolvedValue({ anonymized: true });
  exportContactData.mockResolvedValue({ contact: {} });
  checkOptOut.mockResolvedValue({ optedOut: true });
  recordOptOut.mockResolvedValue(undefined);
  auditLogFindMany.mockResolvedValue([]);
});

describe('lgpd.routes — tenant vem só do usuário autenticado', () => {
  it('DELETE /titular/:id: usa req.user.organizationId, ignora um x-organization-id forjado', async () => {
    const app = buildApp({ id: 'u1', organizationId: 'org-real', role: 'ADMIN' });

    await request(app)
      .delete('/api/lgpd/titular/contact-1')
      .set('x-organization-id', 'org-de-outro-tenant');

    expect(eraseContact).toHaveBeenCalledWith('org-real', 'contact-1', 'u1');
  });

  it('GET /titular/:id/export: usa req.user.organizationId, ignora um x-organization-id forjado', async () => {
    const app = buildApp({ id: 'u1', organizationId: 'org-real', role: 'ADMIN' });

    await request(app)
      .get('/api/lgpd/titular/contact-1/export')
      .set('x-organization-id', 'org-de-outro-tenant');

    expect(exportContactData).toHaveBeenCalledWith('org-real', 'contact-1', {
      requestedByUserId: 'u1',
      encryptionPassword: undefined,
    });
  });
});

describe('lgpd.routes — RBAC na exclusão irreversível de titular', () => {
  it('bloqueia CLOSER/SDR/VISUALIZADOR com 403 e não chama o service', async () => {
    const app = buildApp({ id: 'u1', organizationId: 'org-real', role: 'VISUALIZADOR' });

    const res = await request(app).delete('/api/lgpd/titular/contact-1');

    expect(res.status).toBe(403);
    expect(eraseContact).not.toHaveBeenCalled();
  });

  it('permite ADMIN', async () => {
    const app = buildApp({ id: 'u1', organizationId: 'org-real', role: 'ADMIN' });

    const res = await request(app).delete('/api/lgpd/titular/contact-1');

    expect(res.status).toBe(200);
    expect(eraseContact).toHaveBeenCalledTimes(1);
  });

  it('permite GESTOR', async () => {
    const app = buildApp({ id: 'u1', organizationId: 'org-real', role: 'GESTOR' });

    const res = await request(app).delete('/api/lgpd/titular/contact-1');

    expect(res.status).toBe(200);
    expect(eraseContact).toHaveBeenCalledTimes(1);
  });

  it('bloqueia a exportação de PII do titular a papéis menores (VISUALIZADOR) com 403', async () => {
    const app = buildApp({ id: 'u1', organizationId: 'org-real', role: 'VISUALIZADOR' });

    const res = await request(app).get('/api/lgpd/titular/contact-1/export');

    expect(res.status).toBe(403);
    expect(exportContactData).not.toHaveBeenCalled();
  });

  it('permite ADMIN/GESTOR exportar o titular', async () => {
    const admin = buildApp({ id: 'u1', organizationId: 'org-real', role: 'ADMIN' });
    const gestor = buildApp({ id: 'u2', organizationId: 'org-real', role: 'GESTOR' });

    const resAdmin = await request(admin).get('/api/lgpd/titular/contact-1/export');
    const resGestor = await request(gestor).get('/api/lgpd/titular/contact-1/export');

    expect(resAdmin.status).toBe(200);
    expect(resGestor.status).toBe(200);
    expect(exportContactData).toHaveBeenCalledTimes(2);
  });
});

// `?limit=-5` chegava como `take: -5` ao Prisma (paginação reversa/erro) e virava HTTP 500. O
// `limit` passa por clampQueryLimit e mantém o teto histórico de 100 desta rota.
describe('lgpd.routes — GET /audit-logs sanea ?limit=', () => {
  const admin = { id: 'u1', organizationId: 'org-real', role: 'ADMIN' };

  it.each([
    ['negativo', '-5', 50],
    ['zero', '0', 50],
    ['não numérico (NaN)', 'abc', 50],
    ['ausente', undefined, 50],
    ['válido', '30', 30],
    ['acima de 100', '999', 100],
  ])('limit %s (?limit=%s) → take %i', async (_label, raw, expectedTake) => {
    const app = buildApp(admin);
    const url = raw === undefined ? '/api/lgpd/audit-logs' : `/api/lgpd/audit-logs?limit=${raw}`;

    const res = await request(app).get(url);

    expect(res.status).toBe(200);
    expect(auditLogFindMany).toHaveBeenCalledTimes(1);
    expect(auditLogFindMany.mock.calls[0][0]).toMatchObject({
      where: { tenantId: 'org-real' },
      take: expectedTake,
    });
  });

  it('bloqueia VISUALIZADOR com 403 sem consultar o banco', async () => {
    const app = buildApp({ ...admin, role: 'VISUALIZADOR' });

    const res = await request(app).get('/api/lgpd/audit-logs?limit=-5');

    expect(res.status).toBe(403);
    expect(auditLogFindMany).not.toHaveBeenCalled();
  });
});

describe('lgpd.routes — opt-out exige papel mínimo e normaliza canal', () => {
  it('GET /opt-out/:id bloqueia VISUALIZADOR com 403 sem chamar o service', async () => {
    const app = buildApp({ id: 'u1', organizationId: 'org-real', role: 'VISUALIZADOR' });

    const res = await request(app).get('/api/lgpd/opt-out/contact-1');

    expect(res.status).toBe(403);
    expect(checkOptOut).not.toHaveBeenCalled();
  });

  it('GET /opt-out/:id normaliza channel em caixa alta', async () => {
    const app = buildApp({ id: 'u1', organizationId: 'org-real', role: 'SDR' });

    const res = await request(app).get('/api/lgpd/opt-out/contact-1?channel=EMAIL');

    expect(res.status).toBe(200);
    expect(checkOptOut).toHaveBeenCalledWith('contact-1', 'email', 'org-real');
  });

  it('GET /opt-out/:id rejeita channel desconhecido com 400', async () => {
    const app = buildApp({ id: 'u1', organizationId: 'org-real', role: 'ADMIN' });

    const res = await request(app).get('/api/lgpd/opt-out/contact-1?channel=sms');

    expect(res.status).toBe(400);
    expect(checkOptOut).not.toHaveBeenCalled();
  });

  it('POST /opt-out normaliza channel/scope/originChannel antes do service', async () => {
    const app = buildApp({ id: 'u1', organizationId: 'org-real', role: 'CLOSER' });

    const res = await request(app)
      .post('/api/lgpd/opt-out')
      .send({ contactId: 'contact-1', channel: 'WhatsApp', scope: 'GLOBAL', originChannel: 'MANUAL' });

    expect(res.status).toBe(201);
    expect(recordOptOut).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-real',
        contactId: 'contact-1',
        channel: 'whatsapp',
        scope: 'global',
        originChannel: 'manual',
      }),
    );
  });
});
