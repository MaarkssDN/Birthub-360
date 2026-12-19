import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { DedupExecutorError } from '../../deduplication/contactDedupExecutor.js';
import { type ContactDedupDeps, createContactDedupRouter } from '../contactDedup.routes.js';

/** Rotas dedup contato sintéticas: papel, tenant da sessão, validação e mapa de erros. */
function buildApp(role: string, deps: Partial<ContactDedupDeps> = {}) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as { user?: unknown }).user = {
      id: 'user-1',
      email: 'a@b.c',
      role,
      organizationId: 'org-sessao',
    };
    next();
  });
  app.use(
    '/api/contacts/dedup',
    createContactDedupRouter({
      preview: vi.fn(async () => ({ groups: [], truncated: false })),
      merge: vi.fn(async (input) => ({ id: 'journal-1', organizationId: input.organizationId })),
      revert: vi.fn(async () => ({ id: 'journal-1', status: 'REVERTED' })),
      ignore: vi.fn(async () => ({ id: 'ignore-1' })),
      ...deps,
    } as ContactDedupDeps),
  );
  return app;
}

const mergePayload = {
  survivorId: 'c1',
  duplicateId: 'c2',
  idempotencyKey: 'k1',
  expectedUpdatedAt: {
    survivor: '2026-12-13T00:00:00.000Z',
    duplicate: '2026-12-13T00:00:00.000Z',
  },
  organizationId: 'org-do-payload-deve-ser-ignorada',
};

describe('contactDedup routes', () => {
  it('SDR não acessa preview (403)', async () => {
    const res = await request(buildApp('SDR')).get('/api/contacts/dedup/preview');
    expect(res.status).toBe(403);
  });

  it('ADMIN preview usa organização da sessão', async () => {
    const preview = vi.fn(async () => ({ groups: [], truncated: false }));
    const res = await request(buildApp('ADMIN', { preview })).get('/api/contacts/dedup/preview');
    expect(res.status).toBe(200);
    expect(preview).toHaveBeenCalledWith('org-sessao', { limit: undefined });
  });

  it('merge ignora organizationId do payload e usa sessão + ator', async () => {
    const merge = vi.fn(async (input: { organizationId: string; actorId?: string }) => ({
      id: 'j1',
      organizationId: input.organizationId,
      actorId: input.actorId,
    }));
    const res = await request(buildApp('GESTOR', { merge: merge as never }))
      .post('/api/contacts/dedup/merge')
      .send(mergePayload);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ organizationId: 'org-sessao', actorId: 'user-1' });
  });

  it('merge com payload inválido → 400 sem chamar executor', async () => {
    const merge = vi.fn();
    const res = await request(buildApp('ADMIN', { merge: merge as never }))
      .post('/api/contacts/dedup/merge')
      .send({ survivorId: 'c1' });
    expect(res.status).toBe(400);
    expect(merge).not.toHaveBeenCalled();
  });

  it('erro do executor mapeia status (NOT_FOUND 404, PLAN_STALE 409)', async () => {
    const notFound = buildApp('ADMIN', {
      revert: vi.fn(async () => {
        throw new DedupExecutorError('NOT_FOUND', 'journal not found in tenant');
      }) as never,
    });
    const res404 = await request(notFound).post('/api/contacts/dedup/journals/x/revert');
    expect(res404.status).toBe(404);
    expect(res404.body.code).toBe('NOT_FOUND');

    const stale = buildApp('ADMIN', {
      merge: vi.fn(async () => {
        throw new DedupExecutorError('PLAN_STALE', 'contact changed since preview; re-preview');
      }) as never,
    });
    const res409 = await request(stale).post('/api/contacts/dedup/merge').send(mergePayload);
    expect(res409.status).toBe(409);
    expect(res409.body.code).toBe('PLAN_STALE');
  });

  it('ignore valida mínimo de membros', async () => {
    const res = await request(buildApp('ADMIN'))
      .post('/api/contacts/dedup/ignore')
      .send({ memberIds: ['c1'], strongKeys: ['email:a@b.c'] });
    expect(res.status).toBe(400);
  });
});
